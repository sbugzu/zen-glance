export { }

// ─── Dynamic DNR rules ─────────────────────────────────────────────────────────
// We use a global dynamic rule (no tabIds) to strip framing-related security
// headers across ALL sub-frames. This is needed because GitHub and similar
// sites gate framing at the HTTP-header level and the rule must be in place
// BEFORE the request is made (session rules with tabIds require the tab to
// already exist, which creates a race condition on the first load).
const STRIP_HEADERS_RULE_ID = 1

function buildStripRule(tabId?: number): chrome.declarativeNetRequest.Rule {
  return {
    id: STRIP_HEADERS_RULE_ID,
    priority: 1,
    action: {
      type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
      responseHeaders: [
        {
          header: "x-frame-options",
          operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE
        },
        {
          header: "content-security-policy",
          operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE
        },
        {
          header: "content-security-policy-report-only",
          operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE
        }
      ]
    },
    condition: tabId !== undefined
      ? {
        tabIds: [tabId],
        resourceTypes: [chrome.declarativeNetRequest.ResourceType.SUB_FRAME]
      }
      : {
        urlFilter: "*zg_preview=*",
        resourceTypes: [chrome.declarativeNetRequest.ResourceType.SUB_FRAME]
      }
  }
}

// ─── Session rules (per-tab, for active Glance panels) ─────────────────────────
// When Glance opens, we add a session rule scoped to that tab so that
// the target page's CSP/XFO headers are stripped only for that tab's sub-frames.
// When Glance closes, we remove the session rule.
// We use `tabId` directly as the DNR `ruleId` to make this entirely stateless
// and immune to Service Worker lifecycle restarts!

async function addGlanceSessionRule(tabId: number) {
  const ruleId = 100000 + tabId; // Safe rule ID space
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [ruleId],
      addRules: [{ ...buildStripRule(tabId), id: ruleId }]
    })
  } catch (e) {
    console.warn("[Zen Glance] Failed to add session rule for tab", tabId, e)
  }
}

async function removeGlanceSessionRule(tabId: number) {
  const ruleId = 100000 + tabId;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ruleId] })
  } catch (e) {
    console.warn("[Zen Glance] Failed to remove session rule for tab", tabId, e)
  }
}

async function applyDynamicRules(enabled: boolean) {
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [STRIP_HEADERS_RULE_ID],
      addRules: enabled ? [buildStripRule()] : []
    })
  } catch (e) {
    console.error("[Zen Glance] Failed to update dynamic rules:", e)
  }
}

// ─── Install / Startup ────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async () => {
  const { glanceEnabled } = await chrome.storage.local.get("glanceEnabled")
  const enabled = glanceEnabled !== false
  await chrome.storage.local.set({ glanceEnabled: enabled })
  await applyDynamicRules(enabled)
  console.log("[Zen Glance] installed, enabled:", enabled)
})

chrome.runtime.onStartup.addListener(async () => {
  const { glanceEnabled } = await chrome.storage.local.get("glanceEnabled")
  await applyDynamicRules(glanceEnabled !== false)
})

// ─── Helpers ──────────────────────────────────────────────────────────────────

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
}

// ─── Message handlers ─────────────────────────────────────────────────────────

type Message =
  | { type: "SET_ENABLED"; enabled: boolean }
  | { type: "GET_ENABLED" }
  | { type: "FETCH_TITLE"; url: string }
  | { type: "GLANCE_OPENED" }
  | { type: "GLANCE_CLOSED" }
  | { type: "ZG_BOUNCE_NAVIGATE"; url: string }

chrome.runtime.onMessage.addListener(
  (message: Message, sender, sendResponse) => {
    if (message.type === "ZG_BOUNCE_NAVIGATE") {
      const tabId = sender.tab?.id
      if (tabId !== undefined) {
        chrome.tabs.sendMessage(tabId, { type: "ZG_DO_NAVIGATE", url: message.url })
      }
      sendResponse({ ok: true })
      return true
    }
    if (message.type === "SET_ENABLED") {
      const enabled = Boolean(message.enabled)
      chrome.storage.local.set({ glanceEnabled: enabled }, async () => {
        await applyDynamicRules(enabled)
        sendResponse({ ok: true })
      })
      return true
    }

    if (message.type === "GET_ENABLED") {
      chrome.storage.local.get("glanceEnabled", (result) => {
        sendResponse({ enabled: result.glanceEnabled !== false })
      })
      return true
    }

    if (message.type === "GLANCE_OPENED") {
      const tabId = sender.tab?.id
      if (tabId !== undefined) {
        addGlanceSessionRule(tabId).then(() => sendResponse({ ok: true }))
        return true
      }
      sendResponse({ ok: false })
      return
    }

    if (message.type === "GLANCE_CLOSED") {
      const tabId = sender.tab?.id
      if (tabId !== undefined) {
        removeGlanceSessionRule(tabId).then(() => sendResponse({ ok: true }))
        return true
      }
      sendResponse({ ok: false })
      return
    }

    if (message.type === "FETCH_TITLE") {
      const { url } = message

      // Extension background scripts bypass CORS — we can fetch any URL freely.
      // We stream only the first 16 KB to find <title> inside <head>.
      fetch(url, {
        method: "GET",
        headers: { Accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(8000)
      })
        .then((res) => {
          if (!res.ok) {
            sendResponse({ title: null })
            return
          }
          const reader = res.body?.getReader()
          if (!reader) {
            sendResponse({ title: null })
            return
          }

          // Single TextDecoder instance with stream:true is required so that
          // multi-byte characters (Chinese, emoji…) split across chunk boundaries
          // are decoded correctly instead of producing replacement characters.
          const decoder = new TextDecoder("utf-8", { fatal: false })
          let html = ""

          const pump = (): Promise<void> =>
            reader.read().then(({ done, value }) => {
              html += decoder.decode(value ?? new Uint8Array(), { stream: !done })

              // 16 KB is well beyond any <head> block
              if (done || html.length >= 16384) {
                reader.cancel()

                // [\s\S]{1,400}? — non-greedy, handles titles spread across lines
                const match = html.match(
                  /<title[^>]*>([\s\S]{1,400}?)<\/title>/i
                )
                const title = match
                  ? decodeHtmlEntities(match[1].trim().replace(/\s+/g, " "))
                  : null
                sendResponse({ title })
                return
              }
              return pump()
            })

          pump().catch(() => sendResponse({ title: null }))
        })
        .catch(() => sendResponse({ title: null }))

      return true // keep message channel open for async response
    }
  }
)
