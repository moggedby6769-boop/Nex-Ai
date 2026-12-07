import {createRoot} from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import './nex-polish.css';
import './nex-design-system.css';
import './nex-visual-foundation.css';
import './nex-bottom-nav.css';
import './nex-quiz-home.css';
import './nex-placement-test.css';
import './nex-premium.css';
import './nex-layout-rebuild.css';
import './nex-unified-redesign.css';
import './nex-production-visual-pass.css';
import './nex-claude-prototype-port.css';

createRoot(document.getElementById('root')!).render(<App />);


// Check for deployed app updates while the installed PWA is open.
registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    const checkForUpdate = () => {
      if (document.visibilityState === 'visible') void registration.update();
    };
    checkForUpdate();
    window.setInterval(checkForUpdate, 60_000);
    window.addEventListener('pageshow', checkForUpdate);
    document.addEventListener('visibilitychange', checkForUpdate);
  },
});
