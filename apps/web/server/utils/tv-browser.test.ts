import { describe, expect, it } from 'vitest'
import { isTvBrowser } from './tv-browser'

describe('TV home routing', () => {
  it.each([
    'Mozilla/5.0 (Linux; Android 12) BrowseHere/7.1',
    'Mozilla/5.0 (Linux; Android 11; sdk_google_atv64_amati_arm64)',
    'Mozilla/5.0 (Linux; Android 10; BRAVIA 4K)',
    'Mozilla/5.0 (Linux; Android 9; SHIELD Android TV)',
    'Mozilla/5.0 (Linux; Android 11; AFTKA) Silk/100',
    'Mozilla/5.0 (SMART-TV; Linux; Tizen 7.0) SamsungBrowser/5.0',
    'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.41',
    'Mozilla/5.0 (webOS; TV; Linux)',
    'Mozilla/5.0 (Linux; Android 12; Chromecast)',
    'Mozilla/5.0 (Linux; Android 10) TV Bro/2',
    'Mozilla/5.0 (Linux; Google TV) Chrome/120',
    'Mozilla/5.0 (Linux; VIDAA) AppleWebKit/537.36',
    'Mozilla/5.0 HbbTV/1.5.1',
    'Mozilla/5.0 CrKey/1.56',
  ])('recognizes %s', ua => expect(isTvBrowser(ua)).toBe(true))

  it.each([
    '', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile Safari/604.1',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/125 Mobile',
    'Mozilla/5.0 (Linux; Android 11; K) Silk/123',
    'Mozilla/5.0 (Linux; Tizen 5.5; SAMSUNG SM-R800) Mobile',
    'Mozilla/5.0 (webOS/1.4.5; Palm Pre)',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1',
    'Mozilla/5.0 (Linux; Android 14; AFTERNOON-TEST)'.toLowerCase(),
  ])('leaves %s on the home page', ua => expect(isTvBrowser(ua)).toBe(false))
})
