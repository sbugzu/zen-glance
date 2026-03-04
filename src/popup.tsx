import { useEffect, useState } from "react"
import "./popup.css"

function Popup() {
  const [enabled, setEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    chrome.runtime.sendMessage({ type: "GET_ENABLED" }, (res) => {
      if (res?.enabled !== undefined) setEnabled(res.enabled)
      setLoading(false)
    })
  }, [])

  const toggle = (next: boolean) => {
    setSaving(true)
    setEnabled(next)
    chrome.runtime.sendMessage({ type: "SET_ENABLED", enabled: next }, () => {
      setSaving(false)
      // Notify active tab's content script
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.id) {
          chrome.tabs.sendMessage(tabs[0].id, {
            type: "GLANCE_TOGGLE",
            enabled: next
          })
        }
      })
    })
  }

  return (
    <div className="popup-root">
      <header className="popup-header">
        <div className="popup-logo">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <defs>
              <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#a78bfa" />
                <stop offset="100%" stopColor="#60a5fa" />
              </linearGradient>
            </defs>
            <path d="M12 3C7 3 3 7.5 3 12s4 9 9 9 9-4 9-9S17 3 12 3Z" fill="url(#g1)" opacity="0.15" />
            <path d="M8 12c0-2.2 1.8-4 4-4s4 1.8 4 4-1.8 4-4 4-4-1.8-4-4Z" stroke="url(#g1)" strokeWidth="2" />
            <path d="M3 12h3M18 12h3M12 3v3M12 18v3" stroke="url(#g1)" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
        <div className="popup-title-group">
          <h1 className="popup-title">Zen Glance</h1>
          <p className="popup-subtitle">Link preview overlay</p>
        </div>
      </header>

      <div className="popup-body">
        <div className="popup-row">
          <div className="popup-row-text">
            <span className="popup-row-label">Enable Glance</span>
            <span className="popup-row-desc">
              Hover to preview · Click to glance
            </span>
          </div>
          <button
            className={`toggle ${enabled ? "on" : "off"} ${saving ? "saving" : ""}`}
            disabled={loading || saving}
            onClick={() => toggle(!enabled)}
            aria-label={enabled ? "Disable Glance" : "Enable Glance"}
            aria-pressed={enabled}>
            <span className="toggle-thumb" />
          </button>
        </div>

        <div className="popup-divider" />

        <div className="popup-tip">
          <span className="popup-tip-icon">💡</span>
          <span>
            Hold pointer over any link for <strong>0.4s</strong> for a quick preview,
            or click a link to open the glance panel. Press <kbd>Esc</kbd> to dismiss.
          </span>
        </div>
      </div>

      <footer className="popup-footer">
        <span>Zen Glance v1.0</span>
      </footer>
    </div>
  )
}

export default Popup
