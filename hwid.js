/*!
 * ShadowORBS - HWID Collector
 */
const os = require("os");
const { execSync } = require("child_process");

function getHWID() {
  try {
    // Windows: UUID материнской платы
    if (process.platform === "win32") {
      const out = execSync("wmic csproduct get uuid", { encoding: "utf8", windowsHide: true });
      const lines = out.trim().split("\n").map(l => l.trim()).filter(Boolean);
      if (lines[1] && lines[1] !== "UUID") return lines[1];
    }
    // Linux/Mac fallback: MAC-адрес
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name]) {
        if (!net.internal && net.mac && net.mac !== "00:00:00:00:00:00") return net.mac;
      }
    }
  } catch (e) {}
  return "UNKNOWN-" + os.hostname();
}

function getSystemInfo() {
  return {
    hwid: getHWID(),
    name: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    cpus: os.cpus().length,
    cpuModel: os.cpus()[0]?.model || "unknown",
    totalMem: Math.round(os.totalmem() / 1024 / 1024 / 1024) + " GB",
  };
}

module.exports = { getHWID, getSystemInfo };