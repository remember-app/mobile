import type { Consumable } from '@/models';
import type { ProjectId } from '@/types/id';

import { request } from './client';
import { toConsumable } from './map';
import type { DonateConsumablesWire } from './wire';

export type ConsumableShare = {
  money?: number;
  storage?: number;
};

export function shareConsumables(
  token: string,
  projectId: ProjectId,
  share: ConsumableShare,
): Promise<{ project: Consumable; contribution: { money: number; storage: number } }> {
  return request<DonateConsumablesWire>(`/v1/projects/${projectId}/consumables`, {
    method: 'POST',
    body: share,
    token,
  }).then((wire) => ({
    project: toConsumable(wire.project),
    contribution: {
      money: Number(wire.contribution.money),
      storage: Number(wire.contribution.storage),
    },
  }));
}
