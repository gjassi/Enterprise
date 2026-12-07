import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Cos9 } from './os/Cos9';
import './os/themes.css';
import './os/wallpapers.css';
import './os/os.css';
import './enterprise/enterprise.css';
import './browser/browser.css';
import './ships/ships.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Cos9 />
  </StrictMode>,
);
