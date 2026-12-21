import React, { useState, useSyncExternalStore } from 'react';
import { Download } from 'lucide-react';
import Dialog from './Dialog';
import './install.css';

// The browser can offer installation before the sign-in check finishes.
// Keep the single-use event across transitions between account screens.
const standalone = window.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)');
let offer = null;
let installed = false;
const listeners = new Set();
function changed() {
  listeners.forEach(listener => listener());
}
function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function status() {
  if (installed || standalone.matches || navigator.standalone) return 'installed';
  return offer ? 'ready' : 'guide';
}
standalone.addEventListener('change', changed);
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  offer = event;
  changed();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  offer = null;
  changed();
});

function Steps() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return <ol>
    <li>Open Ledgerly in <b>Safari</b> and tap <b>Share</b>.</li>
    <li>Choose <b>Add to Home Screen</b>.</li>
    <li>Turn on <b>Open as Web App</b> if shown, then tap <b>Add</b>.</li>
  </ol>;
  if (/Android/i.test(navigator.userAgent)) return <ol>
    <li>Open Ledgerly in <b>Chrome</b>.</li>
    <li>Tap the <b>⋮</b> menu and choose <b>Add to Home screen</b> or <b>Install app</b>.</li>
    <li>Choose <b>Install</b> if prompted, then open Ledgerly from your home screen.</li>
  </ol>;
  return <p>Open Ledgerly in Chrome or Edge and look for the install icon in the address bar. On a Mac, you can also use Safari’s <b>File → Add to Dock</b> option.</p>;
}

export default function InstallApp() {
  const state = useSyncExternalStore(subscribe, status);
  const [guide, setGuide] = useState(false);
  if (state === 'installed') return null;

  async function install() {
    if (!offer) return setGuide(true);
    const prompt = offer;
    offer = null;
    changed();
    setGuide(false);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') {
        installed = true;
        changed();
      }
    } catch {
      setGuide(true);
    }
  }

  return <>
    <button type="button" className="install-app" onClick={install}>
      <Download size={16} aria-hidden="true"/>Install app
    </button>
    {guide && <Dialog title="Install Ledgerly" close={() => setGuide(false)}>
      <div className="install-guide">
        <img src="/ledgerly-192.png" alt="" width="52" height="52"/>
        <strong>Ledgerly</strong>
      </div>
      <div className="install-steps"><Steps/></div>
      {state === 'ready' && <button className="primary" onClick={install}>Install now</button>}
    </Dialog>}
  </>;
}
