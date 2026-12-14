// Тестовый контур отличается только иконкой с бейджем «T»: bundle id общий
// с продом, потому что в TestFlight оба контура — одно приложение ASC.
// APP_CONTOUR задаётся профилем в eas.json и виден во всех фазах сборки,
// включая подсчёт fingerprint; EAS_BUILD_PROFILE виден не везде.
const TEST_ICON = './assets/logo/logo-1024-icon-test.png';

module.exports = ({ config }) => ({
  ...config,
  icon: process.env.APP_CONTOUR === 'test' ? TEST_ICON : config.icon,
});
