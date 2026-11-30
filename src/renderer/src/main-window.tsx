import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

function App(): JSX.Element {
  return <main className="shell">SearchEngine</main>;
}

createRoot(document.getElementById('root')!).render(<App />);
