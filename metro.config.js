// Learn more https://docs.expo.io/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// The bundled Quran database (assets/db/quran.db, built by `npm run data:build`)
// ships as a binary asset that expo-sqlite copies out on first launch, so Metro
// has to treat `.db` as an asset rather than try to parse it as source.
config.resolver.assetExts.push('db');

module.exports = config;
