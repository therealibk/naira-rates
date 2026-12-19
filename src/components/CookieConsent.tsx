"use client";

import { useEffect, useRef } from "react";
import styles from "./CookieConsent.module.css";

/*
 * Cookie banner after the Monzo reference: a white card with a question, one line of text,
 * and Accept all / Reject all side by side, over a dimmed page.
 * Google Tag Manager (which loads Google Analytics) only loads after "Accept all".
 * Nothing is stored or loaded before a choice; the choice is kept in localStorage.
 */
const GTM_ID = "GTM-NZDW92BF";
const KEY = "bnr-cookie-choice";
const OPEN_EVENT = "bnr:cookie-settings";

type Choice = "accepted" | "rejected";

declare global {
  interface Window {
    dataLayer?: unknown[];
  }
}

function readChoice(): Choice | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "accepted" || v === "rejected" ? v : null;
  } catch {
    return null;
  }
}

function loadTagManager() {
  if (document.getElementById("gtm-script")) return;
  const dl = (window.dataLayer = window.dataLayer || []);
  // Google's gtag() pushes its arguments object; Tag Manager only reads consent commands in that form.
  function gtag(...args: unknown[]) {
    void args;
    // eslint-disable-next-line prefer-rest-params
    dl.push(arguments);
  }
  // Consent mode: analytics only. Advertising storage and signals stay off.
  gtag("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  dl.push({ "gtm.start": Date.now(), event: "gtm.js" });
  const s = document.createElement("script");
  s.id = "gtm-script";
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
  document.head.appendChild(s);
}

// Removes Google Analytics cookies (_ga, _ga_XXXX) after someone changes their mind.
function clearAnalyticsCookies() {
  const host = location.hostname;
  const domains = [host, `.${host}`, `.${host.split(".").slice(-2).join(".")}`];
  for (const part of document.cookie.split(";")) {
    const name = part.split("=")[0].trim();
    if (!name.startsWith("_ga") && !name.startsWith("_gid")) continue;
    for (const d of domains) document.cookie = `${name}=; Max-Age=0; path=/; domain=${d}`;
    document.cookie = `${name}=; Max-Age=0; path=/`;
  }
}

export function CookieConsent() {
  const ref = useRef<HTMLDialogElement>(null);

  // The dialog is opened and closed directly (showModal/close), so no React state is needed.
  useEffect(() => {
    const show = () => {
      const d = ref.current;
      if (d && !d.open) d.showModal();
    };
    const choice = readChoice();
    if (choice === "accepted") loadTagManager();
    if (choice === null) show();
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  function choose(choice: Choice) {
    const before = readChoice();
    try {
      localStorage.setItem(KEY, choice);
    } catch {
      /* private mode: the choice lasts for this page only */
    }
    ref.current?.close();
    if (choice === "accepted") loadTagManager();
    if (choice === "rejected" && before === "accepted") {
      // Tag Manager is already running on this page; clear its cookies and reload without it.
      clearAnalyticsCookies();
      location.reload();
    }
  }

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="cookie-title"
      aria-describedby="cookie-text"
      // Escape is not a choice: keep the question open until a button is pressed.
      onCancel={(e) => e.preventDefault()}
    >
      <h2 id="cookie-title" className={styles.title}>
        Can we use analytics cookies?
      </h2>
      <p id="cookie-text" className={styles.text}>
        They let Google Analytics count visits and show us which pages people use, so we can improve the site.
        They only turn on if you accept, and you can change your mind under Cookie settings at the bottom of any
        page.
      </p>
      <div className={styles.buttons}>
        <button type="button" className={styles.button} onClick={() => choose("accepted")}>
          Accept all
        </button>
        <button type="button" className={styles.button} onClick={() => choose("rejected")}>
          Reject all
        </button>
      </div>
    </dialog>
  );
}

/* Footer link that reopens the banner. */
export function CookieSettingsLink() {
  return (
    <button type="button" className={styles.settings} onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      Cookie settings
    </button>
  );
}
