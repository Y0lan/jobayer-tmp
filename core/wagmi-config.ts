import { createAppKit } from '@reown/appkit'
import { EthersAdapter } from '@reown/appkit-adapter-ethers'
import { mainnet, sepolia } from '@reown/appkit/networks'

// Development-friendly configuration
const isDevelopment = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname.includes('127.0.0.1'))

// Use professional QuickNode endpoints for better reliability
const customMainnet = {
  ...mainnet,
  rpcUrls: {
    public: { http: ['https://rough-prettiest-leaf.quiknode.pro/5e189d048c8cf8ae4e56ef2d3574847551bc5d01/'] },
    default: { http: ['https://rough-prettiest-leaf.quiknode.pro/5e189d048c8cf8ae4e56ef2d3574847551bc5d01/'] }
  }
}

const customSepolia = {
  ...sepolia,
  rpcUrls: {
    public: { http: ['https://divine-wiser-smoke.ethereum-sepolia.quiknode.pro/0ca42530efa6e114e6264b2c01e55131ce52d2d3/'] },
    default: { http: ['https://divine-wiser-smoke.ethereum-sepolia.quiknode.pro/0ca42530efa6e114e6264b2c01e55131ce52d2d3/'] }
  }
}

// Use your real Reown project ID
export const projectId = process.env.REACT_APP_REOWN_PROJECT_ID || '3faedf46efc1519b49cc31c87b0e08f1'

// Get current URL for metadata
const getCurrentUrl = () => {
  if (typeof window !== 'undefined') {
    return window.location.origin
  }
  return 'https://localhost:5173'
}

export const metadata = {
  name: 'Uniswap Trading Widget',
  description: 'Trade tokens with automatic tax collection and WalletConnect',
  url: getCurrentUrl(),
  icons: ['https://avatars.githubusercontent.com/u/37784886']
}

// Enhanced AppKit configuration with error handling
let modal: any = null

try {
  modal = createAppKit({
    adapters: [new EthersAdapter()],
    networks: [customMainnet, ...(isDevelopment ? [customSepolia] : [])],
    metadata,
    projectId,
    features: {
      analytics: false, // Keep disabled to reduce background requests
      email: false, // Keep disabled for simplicity
      socials: [], // Keep disabled
      emailShowWallets: true, // Can enable with valid project ID
      onramp: false, // Keep disabled
      swaps: false, // Keep disabled to avoid conflicts with our custom trading
      history: false // Keep disabled to reduce RPC calls
    },
    themeMode: 'light',
    themeVariables: {
      '--w3m-z-index': 1000
    },
    // Add development-specific configurations
    ...(isDevelopment && {
      enableWalletConnect: true,
      enableInjected: true,
      enableCoinbase: false // May cause issues in development
    })
  })
} catch (error) {
  console.warn('AppKit initialization failed, using fallback:', error.message)

  // Fallback modal implementation for development
  modal = {
    open: (options?: any) => {
      console.log('AppKit Modal - Open requested:', options)
      return Promise.resolve()
    },
    close: () => {
      console.log('AppKit Modal - Close requested')
      return Promise.resolve()
    },
    getWalletProvider: () => {
      return window.ethereum || null
    },
    getState: () => ({
      selectedNetworkId: window.ethereum?.chainId || null,
      open: false
    }),
    subscribeState: (callback: (state: any) => void) => {
      // Simple fallback subscription
      const checkState = () => {
        callback({
          open: false,
          selectedNetworkId: window.ethereum?.chainId || null
        })
      }

      // Check for ethereum availability changes
      if (window.ethereum && typeof window.ethereum.on === 'function') {
        window.ethereum.on('chainChanged', checkState)
        window.ethereum.on('accountsChanged', checkState)
      }

      return () => {
        if (window.ethereum && typeof window.ethereum.removeListener === 'function') {
          window.ethereum.removeListener('chainChanged', checkState)
          window.ethereum.removeListener('accountsChanged', checkState)
        }
      }
    }
  }
}

export { modal }