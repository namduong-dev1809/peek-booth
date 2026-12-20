import { Config } from "@remotion/cli/config";

// Clips, voice and timings come straight from ../rec (record.mjs and voice.py write there).
Config.setPublicDir("../rec");
Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
