// Тестовый контур отличается только иконкой с бейджем «T»: bundle id общий
// с продом, потому что в TestFlight оба контура — одно приложение ASC.
// Отдельный id потребовал бы отдельной записи приложения в App Store Connect.
const TEST_ICON = './assets/logo/logo-1024-icon-test.png';

module.exports = ({ config }) => ({
  ...config,
  icon: process.env.EAS_BUILD_PROFILE === 'testflight' ? TEST_ICON : config.icon,
});
