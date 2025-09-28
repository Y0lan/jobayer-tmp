import React from 'react'
import ReactDOM from 'react-dom/client'
import TradingWidget from '../examples/trading-widget'
import './index.css'

// Enhanced ethereum property conflict prevention
const preventEthereumConflicts = () => {
  // Store reference to original ethereum object if it exists
  const originalEthereum = window.ethereum;

  // Suppress extension conflict errors
  const originalError = console.error;
  console.error = (...args) => {
    if (args[0]?.includes?.('Cannot redefine property: ethereum') ||
        args[0]?.includes?.('evmAsk') ||
        args[0]?.includes?.('runtime.lastError') ||
        args[0]?.includes?.('Property ethereum already defined') ||
        args[0]?.includes?.('Wallet extension')) {
      return; // Suppress these specific errors
    }
    originalError.apply(console, args);
  };

  // Prevent ethereum property redefinition
  if (typeof window !== 'undefined') {
    try {
      // If ethereum already exists, preserve it
      if (window.ethereum && !Object.getOwnPropertyDescriptor(window, 'ethereum')?.configurable) {
        console.log('Ethereum property already locked, using existing provider');
        return;
      }

      // Make ethereum property configurable to prevent conflicts
      if (window.ethereum) {
        Object.defineProperty(window, 'ethereum', {
          value: window.ethereum,
          writable: true,
          configurable: true,
          enumerable: true
        });
      }
    } catch (error) {
      // Silently handle property definition errors
      console.debug('Ethereum property handling:', error.message);
    }
  }
};

// Run conflict prevention before any other code
preventEthereumConflicts();

// Initialize app after conflict prevention
setTimeout(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <TradingWidget />
    </React.StrictMode>,
  )
}, 100); // Small delay to let wallet extensions initialize