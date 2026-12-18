// Harness-only Expo config plugin (Stage 3B). Applied by `expo prebuild`, so every regeneration of
// android/ gets the same adjustments; build-android.ps1 verifies each one before compiling.
//
// 1. arm64-v8a only (the test phone is arm64), instead of the template's four ABIs.
// 2. No JitPack repository: only the approved public repositories (Google, Maven Central and the
//    Gradle plugin portal) may serve dependencies. A dependency that exists only on JitPack fails
//    the build instead of being fetched from an unapproved source.
// 3. The Gradle distribution download is verified against the official SHA-256 published at
//    services.gradle.org for the pinned version.
const fs = require('fs');
const path = require('path');
const { withGradleProperties, withProjectBuildGradle, withDangerousMod } = require('expo/config-plugins');

const GRADLE_DISTRIBUTION = 'gradle-9.4.1-bin.zip';
// https://services.gradle.org/distributions/gradle-9.4.1-bin.zip.sha256
const GRADLE_DISTRIBUTION_SHA256 = '2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb';

function setProperty(items, key, value) {
  const existing = items.find((item) => item.type === 'property' && item.key === key);
  if (existing) existing.value = value;
  else items.push({ type: 'property', key, value });
}

module.exports = function withHarnessAndroid(config) {
  config = withGradleProperties(config, (cfg) => {
    setProperty(cfg.modResults, 'reactNativeArchitectures', 'arm64-v8a');
    return cfg;
  });

  config = withProjectBuildGradle(config, (cfg) => {
    cfg.modResults.contents = cfg.modResults.contents.replace(/^\s*maven\s*\{\s*url\s+['"]https:\/\/www\.jitpack\.io['"]\s*\}\s*\r?\n/m, '');
    if (/jitpack/i.test(cfg.modResults.contents)) {
      throw new Error('with-harness-android: could not remove the JitPack repository from android/build.gradle');
    }
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, 'gradle', 'wrapper', 'gradle-wrapper.properties');
      let text = fs.readFileSync(file, 'utf8');
      if (!text.includes(`distributions/${GRADLE_DISTRIBUTION}`)) {
        throw new Error(`with-harness-android: unexpected Gradle distribution in ${file}; expected ${GRADLE_DISTRIBUTION}`);
      }
      text = text.replace(/^distributionSha256Sum=.*\r?\n?/m, '');
      text = text.replace(/\s*$/, '\n') + `distributionSha256Sum=${GRADLE_DISTRIBUTION_SHA256}\n`;
      fs.writeFileSync(file, text);
      return cfg;
    },
  ]);

  return config;
};
