/**
 * Versi teks persetujuan pengiriman data ke penyedia AI. Disimpan di preferensi (`aiConsent`).
 * 1 = era Gemini (tidak pernah disimpan; flag lama tanpa versi dianggap belum setuju). 2 = Anthropic (Claude API).
 * Server hanya mengirim data bila aiEnabled && aiScope.tx && aiConsent === AI_CONSENT_VERSION.
 */
export const AI_CONSENT_VERSION = 2;

export function aiConsented(p: { aiEnabled?: boolean; aiScope?: { tx?: boolean }; aiConsent?: number } | undefined | null): boolean {
  return !!p && !!p.aiEnabled && !!p.aiScope?.tx && p.aiConsent === AI_CONSENT_VERSION;
}
