// Единственное отличие тестового контура — иконка с бейджем «T», чтобы на
// телефоне было видно, какой контур запущен. Bundle id у store-сборок общий.
const TEST_ICON = './assets/logo/logo-1024-icon-test.png';

module.exports = ({ config }) => ({
  ...config,
  icon: process.env.EAS_BUILD_PROFILE === 'testflight' ? TEST_ICON : config.icon,
});
