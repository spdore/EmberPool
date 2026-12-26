// Read-only, between samples. No management or clock changes.
const { execFileSync } = require('node:child_process')
module.exports = function gpu() {
  try {
    const fields = [
      'utilization.gpu',
      'clocks.gr',
      'power.draw',
      'temperature.gpu',
      'clocks_event_reasons.sw_thermal_slowdown',
    ]
    const line = execFileSync(
      'nvidia-smi',
      ['--query-gpu=' + fields.join(','), '--format=csv,noheader,nounits'],
      { encoding: 'utf8', windowsHide: true, timeout: 3500 },
    )
      .trim()
      .split('\n')[0]
    const [use, mhz, watts, temp, limit] = line.split(',').map((s) => s.trim())
    return {
      utilizationPct: Number(use),
      clockMHz: Number(mhz),
      powerW: Number(watts),
      tempC: Number(temp),
      thermalSlowdown: limit,
    }
  } catch {
    return null
  }
}
