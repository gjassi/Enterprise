import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// Apply the saved text size before first paint (also on the login screen).
const fs = Number(localStorage.getItem('enterprise.font'));
if (fs) document.documentElement.style.setProperty('--fs', `${fs}px`);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
