"""Upload metadata and screenshots to App Store Connect without fastlane.

Uses an App Store Connect API key from EAS-compatible secrets:
ASC_KEY_ID, ASC_ISSUER_ID, ASC_PRIVATE_KEY_B64 (base64 of the .p8).
"""

import base64
import hashlib
import json
import os
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://api.appstoreconnect.apple.com"
BUNDLE_ID = "com.noxlabs.remember"
ROOT = Path(__file__).resolve().parent.parent
METADATA = ROOT / "fastlane" / "metadata"
SCREENSHOTS = ROOT / "fastlane" / "screenshots"
DISPLAY_TYPE = "APP_IPHONE_61"  # 1206x2622, iPhone with Dynamic Island (medium)
COPYRIGHT = "© 2026 Nox Labs"
PRIVACY_URL = "https://remember-app.github.io/remember-product/privacy.html"
CONTACT_PHONE = "+998 91 956 29 00"
REVIEW_NOTES = (
    "Remember is an invite-only app for collecting photos and videos from private events and "
    "turning them into a shared film with AI. Target audience: friends and families at events. "
    "It solves the problem of shots scattered across phones; its value is one shared memory and "
    "a finished film. The app is free of charge: there are no purchases, no subscriptions and "
    "no In-App Purchase products.\n\n"
    "Demo account: email review-23943e3f@noxlabs.xyz, code 950713. On the registration check "
    "choose the registered path, start login with this email, then verify with the code above. "
    "Invitation code: REV26X. No sample files are required.\n\n"
    "Account deletion: Profile > the \"Log out\" icon at the top right > the dialog offers "
    "Cancel / Delete account / Log out > \"Delete account\" > confirm. Deletion is irreversible, "
    "so it is deliberately a separate deliberate step and never a single tap; the account and all "
    "its media, films, invitations, uploads and sessions are removed immediately and the app "
    "returns to the welcome screen. The demo account is recreated on the next sign-in. A screen "
    "recording of this flow is attached to the App Review Information.\n\n"
    "Main flows: create or join a memory, upload a photo, open a shot's info and tap Report, "
    "create a film, then delete the account as described above. Reports open a pre-filled email "
    "to dev@noxlabs.xyz and are reviewed promptly; organizers can remove any content or member.\n\n"
    "The balance shown in the app is an internal token allowance, not money. It is granted free "
    "of charge when an invitation is accepted, can be shared between participants of the same "
    "event, covers AI rendering and storage, and cannot be bought or sold.\n\n"
    "External services: Postgres, Garage S3, SMTP email delivery, OpenRouter (AI models), Expo "
    "Push. The app works consistently across all regions. No regulated industry. Third-party "
    "content is limited to user-uploaded media and AI-generated films; privacy policy: "
    "https://remember-app.github.io/remember-product/privacy.html"
)


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def der_signature_to_jwt(signature: bytes) -> bytes:
    # openssl produces DER; ES256 JWT needs raw r || s.
    index = 2
    parts = []
    for _ in range(2):
        if signature[index] != 0x02:
            raise ValueError("invalid DER signature")
        length = signature[index + 1]
        index += 2
        value = signature[index:index + length].lstrip(b"\x00")
        parts.append(value.rjust(32, b"\x00"))
        index += length
    return b"".join(parts)


def bearer_token(key_path: str) -> str:
    now = int(time.time())
    header = b64url(json.dumps(
        {"alg": "ES256", "kid": os.environ["ASC_KEY_ID"], "typ": "JWT"},
        separators=(",", ":"),
    ).encode())
    payload = b64url(json.dumps(
        {
            "iss": os.environ["ASC_ISSUER_ID"],
            "iat": now,
            "exp": now + 1200,
            "aud": "appstoreconnect-v1",
        },
        separators=(",", ":"),
    ).encode())
    signature = subprocess.run(
        ["openssl", "dgst", "-sha256", "-sign", key_path],
        input=f"{header}.{payload}".encode(),
        capture_output=True,
        check=True,
    ).stdout
    return f"{header}.{payload}.{b64url(der_signature_to_jwt(signature))}"


def request(token: str, path: str, method: str = "GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        API + path,
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            if response.status == 204:
                return None
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"{method} {path}: {error.code} {error.read().decode()[:400]}") from error


def text(locale: str, name: str) -> str:
    path = METADATA / locale / f"{name}.txt"
    return path.read_text(encoding="utf-8").strip() if path.exists() else ""


def upload_screenshots(token: str, localizations: list) -> None:
    if not SCREENSHOTS.exists():
        return
    for localization in localizations["data"]:
        locale = localization["attributes"]["locale"]
        folder = SCREENSHOTS / locale
        files = sorted(folder.glob("*.png")) if folder.exists() else []
        if not files:
            continue

        sets = request(token, f"/v1/appStoreVersionLocalizations/{localization['id']}/appScreenshotSets")["data"]
        found = next((one for one in sets if one["attributes"].get("screenshotDisplayType") == DISPLAY_TYPE), None)
        if found is None:
            created = request(token, "/v1/appScreenshotSets", method="POST", body={
                "data": {
                    "type": "appScreenshotSets",
                    "attributes": {"screenshotDisplayType": DISPLAY_TYPE},
                    "relationships": {
                        "appStoreVersionLocalization": {
                            "data": {"id": localization["id"], "type": "appStoreVersionLocalizations"}
                        }
                    },
                }
            })
            set_id = created["data"]["id"]
        else:
            set_id = found["id"]

        # Make the upload idempotent: drop previous screenshots in this set.
        existing = request(token, f"/v1/appScreenshotSets/{set_id}/appScreenshots")["data"]
        for screenshot in existing:
            request(token, f"/v1/appScreenshots/{screenshot['id']}", method="DELETE")

        for path in files:
            blob = path.read_bytes()
            reserved = request(token, "/v1/appScreenshots", method="POST", body={
                "data": {
                    "type": "appScreenshots",
                    "attributes": {"fileSize": len(blob), "fileName": path.name},
                    "relationships": {
                        "appScreenshotSet": {"data": {"id": set_id, "type": "appScreenshotSets"}}
                    },
                }
            })["data"]
            for operation in reserved["attributes"]["uploadOperations"]:
                offset = operation.get("offset", 0)
                headers = {item["name"]: item["value"] for item in operation.get("requestHeaders", [])}
                upload = urllib.request.Request(
                    operation["url"],
                    data=blob[offset:offset + operation["length"]],
                    method=operation["method"],
                    headers=headers,
                )
                with urllib.request.urlopen(upload, timeout=30):
                    pass
            request(
                token,
                f"/v1/appScreenshots/{reserved['id']}",
                method="PATCH",
                body={
                    "data": {
                        "type": "appScreenshots",
                        "id": reserved["id"],
                        "attributes": {
                            "uploaded": True,
                            "sourceFileChecksum": hashlib.md5(blob).hexdigest(),
                        },
                    }
                },
            )
        print(f"uploaded {len(files)} screenshots for {locale}")


def ensure_app_info(token: str, app_id: str) -> None:
    infos = request(token, f"/v1/apps/{app_id}/appInfos")["data"]
    for info in infos:
        localizations = request(token, f"/v1/appInfos/{info['id']}/appInfoLocalizations")["data"]
        for localization in localizations:
            request(token, f"/v1/appInfoLocalizations/{localization['id']}", method="PATCH", body={
                "data": {
                    "type": "appInfoLocalizations",
                    "id": localization["id"],
                    "attributes": {
                        "name": "Remember 2",
                        "subtitle": "Shared memories, one film",
                        "privacyPolicyUrl": PRIVACY_URL,
                    },
                }
            })
            print(f"updated app info: {localization['attributes'].get('locale')}")


def ensure_review_detail(token: str, version: dict) -> None:
    existing = request(token, f"/v1/appStoreVersions/{version['id']}/appStoreReviewDetail")
    current = existing.get("data") if existing else None
    attributes = {
        "contactFirstName": "Remember",
        "contactLastName": "Support",
        "contactEmail": "dev@noxlabs.xyz",
        "contactPhone": CONTACT_PHONE,
        "demoAccountRequired": True,
        "notes": REVIEW_NOTES,
    }
    if current:
        request(token, f"/v1/appStoreReviewDetails/{current['id']}", method="PATCH", body={
            "data": {"type": "appStoreReviewDetails", "id": current["id"], "attributes": attributes}
        })
        print("updated app review details")
    else:
        request(token, "/v1/appStoreReviewDetails", method="POST", body={
            "data": {
                "type": "appStoreReviewDetails",
                "attributes": attributes,
                "relationships": {
                    "appStoreVersion": {"data": {"id": version["id"], "type": "appStoreVersions"}}
                },
            }
        })
        print("created app review details")


def main() -> None:
    with tempfile.NamedTemporaryFile(suffix=".p8", delete=False) as key_file:
        key_file.write(base64.b64decode(os.environ["ASC_PRIVATE_KEY_B64"]))
        key_path = key_file.name
    os.chmod(key_path, 0o600)

    token = bearer_token(key_path)

    apps = request(token, "/v1/apps?" + urllib.parse.urlencode({"filter[bundleId]": BUNDLE_ID}))
    if not apps["data"]:
        raise RuntimeError(f"app with bundle id {BUNDLE_ID} not found")
    app_id = apps["data"][0]["id"]

    versions = request(token, f"/v1/apps/{app_id}/appStoreVersions?" + urllib.parse.urlencode(
        {"filter[platform]": "IOS"}
    ))
    if not versions["data"]:
        raise RuntimeError("no iOS App Store version found")
    version = versions["data"][0]

    request(token, f"/v1/appStoreVersions/{version['id']}", method="PATCH", body={
        "data": {"type": "appStoreVersions", "id": version["id"], "attributes": {"copyright": COPYRIGHT}}
    })
    print("updated copyright")

    ensure_app_info(token, app_id)

    localizations = request(token, f"/v1/appStoreVersions/{version['id']}/appStoreVersionLocalizations")
    for localization in localizations["data"]:
        locale = localization["attributes"]["locale"]
        attributes = {}
        # whatsNew нельзя редактировать у первой версии в ASC; добавим для 0.2.0.
        for field, api_field in (("description", "description"), ("keywords", "keywords")):
            value = text(locale, field)
            if value:
                attributes[api_field] = value
        if not attributes:
            continue
        request(
            token,
            f"/v1/appStoreVersionLocalizations/{localization['id']}",
            method="PATCH",
            body={"data": {"id": localization["id"], "type": "appStoreVersionLocalizations", "attributes": attributes}},
        )
        print(f"updated {locale}: {', '.join(sorted(attributes))}")

    upload_screenshots(token, localizations)
    ensure_review_detail(token, version)


if __name__ == "__main__":
    main()
