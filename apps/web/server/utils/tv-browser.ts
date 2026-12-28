// Redirect only on explicit TV signals. Generic Chromium, Silk and Tizen
// also run on phones, tablets or watches. Wide windows get a manual link.
const tvSignals = [
  /\b(?:BrowseHere|TV[ -]?Bro|TV[ -]?Browser|Puffin[ -]?TV|HbbTV|NetCast|Viera|CrKey)\b/i,
  /\b(?:Smart|Google|Android|Fire|Apple|Opera|BRAVIA)[ _-]?TV\b/i,
  /\b(?:BRAVIA|SHIELD Android TV|Chromecast|Roku|VIDAA|VIZIO)\b/i,
  /\bAFT[A-Z0-9]+\b/,
  /(?:^|[ _;(])ATV\d*(?:[ _;)/]|$)/i,
  /\b(?:web[O0]S|Tizen)\b.*\bTV\b/i,
  /\bTV\b.*\b(?:web[O0]S|Tizen)\b/i,
  /\bWeb0S\b/i,
]

export function isTvBrowser(userAgent: string) {
  return tvSignals.some(signal => signal.test(userAgent))
}
