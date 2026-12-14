// Тестовый контур — отдельное приложение: свой bundle id и иконка с бейджем «T».
// Без этого TestFlight-сборка теста ставилась бы поверх продовой.
const TEST_ICON = './assets/logo/logo-1024-icon-test.png';
const TEST_BUNDLE = 'com.noxlabs.remember.test';

module.exports = ({ config }) => {
  const test = process.env.EAS_BUILD_PROFILE === 'testflight';
  return {
    ...config,
    icon: test ? TEST_ICON : config.icon,
    ios: {
      ...config.ios,
      bundleIdentifier: test ? TEST_BUNDLE : config.ios.bundleIdentifier,
    },
  };
};
