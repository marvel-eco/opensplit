/**
 * WhatsApp gateway for SplitEco's phone verification (epic mobile-apps,
 * MB-11). One small interface, one adapter per provider; the code that
 * verifies numbers only sees `WhatsAppGateway`.
 *
 * Today's adapter is Evolution API (self-hosted, https://doc.evolution-api.com):
 * it sends from an ordinary WhatsApp number at no per-message cost. Configure
 * with three runtime secrets; with any missing there is no gateway and phone
 * verification reports itself unavailable.
 *   EVOLUTION_API_URL   e.g. https://wa.example.com
 *   EVOLUTION_API_KEY   the instance's (or global) apikey
 *   EVOLUTION_INSTANCE  the instance name whose WhatsApp number sends
 */

export interface WhatsAppGateway {
  readonly provider: string;
  /** Send a plain text message to an E.164 number; throws when the provider refuses. */
  sendText(toE164: string, text: string): Promise<void>;
}

export interface WhatsAppEnv {
  EVOLUTION_API_URL?: string;
  EVOLUTION_API_KEY?: string;
  EVOLUTION_INSTANCE?: string;
}

export class WhatsAppSendError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Evolution API v2: POST {url}/message/sendText/{instance} with { number, text }. */
export class EvolutionGateway implements WhatsAppGateway {
  readonly provider = "evolution";

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly instance: string,
  ) {}

  async sendText(toE164: string, text: string): Promise<void> {
    const url = `${this.baseUrl.replace(/\/+$/, "")}/message/sendText/${encodeURIComponent(this.instance)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { apikey: this.apiKey, "content-type": "application/json" },
      body: JSON.stringify({ number: toE164.replace(/^\+/, ""), text }),
    });
    if (!res.ok) {
      // Evolution answers 400 with "exists: false" when the number has no WhatsApp.
      let detail = "";
      try {
        detail = JSON.stringify(await res.json()).slice(0, 300);
      } catch {
        /* no body */
      }
      throw new WhatsAppSendError(`evolution: sendText failed (${res.status}) ${detail}`, res.status);
    }
  }
}

/** The configured gateway, or null when WhatsApp isn't set up on this server. */
export function whatsappGateway(env: WhatsAppEnv): WhatsAppGateway | null {
  const url = env.EVOLUTION_API_URL?.trim();
  const key = env.EVOLUTION_API_KEY?.trim();
  const instance = env.EVOLUTION_INSTANCE?.trim();
  if (url && key && instance && /^https:\/\//.test(url)) return new EvolutionGateway(url, key, instance);
  return null;
}
