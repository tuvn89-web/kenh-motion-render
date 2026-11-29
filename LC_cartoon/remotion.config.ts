import { Config } from "@remotion/cli/config";
// Lane cartoon 3D: software GL by default (cloud runners have no GPU); Windows + NVIDIA can use "angle".
Config.setChromiumOpenGlRenderer(process.platform === "win32" ? "angle" : "swangle");
Config.setVideoImageFormat("jpeg");
