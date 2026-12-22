import React from 'react';
import ReactDOM from 'react-dom/client';
import { Boot } from './shell/Boot';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Boot />
  </React.StrictMode>,
);
