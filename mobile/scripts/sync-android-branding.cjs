// Regenerate only branding resources; preserve native build/signing configuration.
const path = require('node:path');
const fs = require('node:fs/promises');
const { setIconAsync } = require('@expo/prebuild-config/build/plugins/icons/withAndroidIcons');
const { setSplashImageDrawablesForThemeAsync } = require(path.join(path.dirname(require.resolve('expo-splash-screen/package.json')), 'plugin/build/withAndroidSplashImages.js'));
const root = path.resolve(__dirname, '..');
async function main() {
  const { expo } = JSON.parse(await fs.readFile(path.join(root, 'app.json'), 'utf8'));
  const splash = expo.plugins.find(p => Array.isArray(p) && p[0] === 'expo-splash-screen')[1];
  await setIconAsync(root, { icon: expo.icon, ...expo.android.adaptiveIcon, isAdaptive: true });
  const images = Object.fromEntries(['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].map(d => [d, splash.image]));
  await setSplashImageDrawablesForThemeAsync(images, 'light', root, splash.imageWidth);
  const colorsPath = path.join(root, 'android/app/src/main/res/values/colors.xml');
  let colors = await fs.readFile(colorsPath, 'utf8');
  for (const [name, value] of Object.entries({ iconBackground: expo.android.adaptiveIcon.backgroundColor, splashscreen_background: splash.backgroundColor })) {
    colors = colors.replace(new RegExp('(<color name="' + name + '">)[^<]*(</color>)'), '$1' + value + '$2');
  }
  await fs.writeFile(colorsPath, colors);
  console.log('Android launcher and splash resources synchronized from app.json.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
