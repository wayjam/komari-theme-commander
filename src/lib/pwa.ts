import { toast } from "sonner"
import i18n from "../i18n"

let registered = false
let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null
type NavigatorWithStandalone = Navigator & {
  standalone?: boolean
}

function isInstalledPwaWindow(): boolean {
  if (typeof window === "undefined") return false
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    Boolean((navigator as NavigatorWithStandalone).standalone)
  )
}

function isThemeServiceWorker(registration: ServiceWorkerRegistration): boolean {
  const worker = registration.active ?? registration.waiting ?? registration.installing
  if (!worker) return false
  try {
    return new URL(worker.scriptURL).pathname === "/sw.js"
  } catch {
    return false
  }
}

async function unregisterBrowserTabServiceWorker(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.getRegistration("/")
    if (!registration || !isThemeServiceWorker(registration)) return
    await registration.unregister()
  } catch (error) {
    console.warn("[pwa] browser-tab sw cleanup failed", error)
  }
}

function t(key: string, fallback: string, vars?: Record<string, string>): string {
  const value = i18n.t(key, { defaultValue: fallback, ...vars })
  return typeof value === "string" ? value : fallback
}

export function registerPwa(): void {
  if (registered) return
  registered = true
  if (typeof window === "undefined") return
  if (!("serviceWorker" in navigator)) return
  if (!isInstalledPwaWindow()) {
    void unregisterBrowserTabServiceWorker()
    return
  }
  void import("virtual:pwa-register").then(({ registerSW }) => {
    updateSW = registerSW({
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return
        const oneHour = 60 * 60 * 1000
        setInterval(() => {
          if (document.visibilityState === "visible") {
            void registration.update().catch((err) => {
              console.warn("[pwa] sw update poll failed", err)
            })
          }
        }, oneHour)
      },
      onNeedRefresh() {
        toast(t("pwa.updateAvailable", "New version available"), {
          description: t("pwa.updateBody", "Reload to switch to the latest build."),
          duration: Number.POSITIVE_INFINITY,
          action: {
            label: t("pwa.updateAction", "Reload"),
            onClick: () => {
              void updateSW?.(true)
            },
          },
          cancel: {
            label: t("pwa.later", "Later"),
            onClick: () => {},
          },
        })
      },
      onOfflineReady() {
        toast.success(t("pwa.offlineReady", "Ready to work offline"), {
          description: t("pwa.offlineReadyBody", "The app shell is cached on this device."),
          duration: 4000,
        })
      },
      onRegisterError(error) {
        console.warn("[pwa] register failed", error)
      },
    })
  }).catch((err) => {
    console.warn("[pwa] virtual:pwa-register import failed", err)
  })
}
