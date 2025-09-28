import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { createUniswapClient, SwapQuote, SwapResult, SwapConfig } from '../core/uniswap-client';
import { modal } from '../core/wagmi-config';

// ============================================================================
// CONFIGURATION
// ============================================================================

/**
 * Token configuration - Update this to trade different tokens
 * Make sure the token has liquidity on Uniswap V2
 */
const TOKEN_CONFIG = {
  address: '0x71a44d1f075c41903cc73840f387909bb226def1',
  symbol: 'DEF1',
  decimals: 18,
  name: 'DEF1'
};

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

interface TradingWidgetProps {
  provider?: ethers.BrowserProvider;
  signer?: ethers.Signer;
}

// ============================================================================
// MAIN TRADING WIDGET COMPONENT
// ============================================================================

/**
 * Complete trading widget for Uniswap V2 with automatic tax collection
 *
 * Features:
 * - WalletConnect integration via Reown AppKit
 * - Real-time price quotes with tax calculations
 * - Buy/Sell functionality with slippage protection
 * - Automatic token approvals
 * - Comprehensive error handling
 * - Balance tracking and refresh
 */
export default function TradingWidget({ provider, signer }: TradingWidgetProps) {
  // ============================================================================
  // STATE MANAGEMENT
  // ============================================================================

  // Connection & SDK state
  const [isConnected, setIsConnected] = useState(false);
  const [sdk, setSdk] = useState<any>(null);

  // Trading state
  const [isBuyMode, setIsBuyMode] = useState(true);
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [isLoadingQuote, setIsLoadingQuote] = useState(false);
  const [isExecutingTrade, setIsExecutingTrade] = useState(false);
  const [txResult, setTxResult] = useState<SwapResult | null>(null);
  const [slippage, setSlippage] = useState(0.5);

  // Balance & wallet state
  const [ethBalance, setEthBalance] = useState('0');
  const [tokenBalance, setTokenBalance] = useState('0');
  const [walletAddress, setWalletAddress] = useState('');

  // ============================================================================
  // WALLET CONNECTION FUNCTIONS
  // ============================================================================

  /**
   * Connect wallet using Reown AppKit modal
   */
  const connectWallet = async () => {
    try {
      // Open Reown modal
      await modal.open();
    } catch (error) {
      console.error('Failed to open wallet modal:', error);
    }
  };

  // Initialize SDK when wallet connection changes
  const initializeSDK = async (retries = 3) => {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const walletProvider = modal.getWalletProvider();
        if (!walletProvider) {
          console.log('No wallet provider available');
          return;
        }

        // Create ethers provider directly from wallet
        const web3Provider = new ethers.BrowserProvider(walletProvider);
        const web3Signer = await web3Provider.getSigner();

      const config: SwapConfig = {
        slippagePercent: slippage,
        deadlineMinutes: 20,
        taxPercent: 1.0,
        taxWallet: '0xC4975f04420237E83558e4417136c8AF0b60137d',
        gasLimit: 250000  // Increased gas limit to handle complex token transfers
      };

      const client = createUniswapClient(web3Provider, web3Signer, config);
      setSdk(client);

        // Get balances and address with timeout handling
        const address = await Promise.race([
          web3Signer.getAddress(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Address request timeout')), 10000))
        ]) as string;

        // Load balances with error handling - don't fail if balance loading fails
        let ethBal = '0';
        let tokenBal = '0';

        try {
          ethBal = await Promise.race([
            client.getEthBalance(address),
            new Promise<string>((_, reject) => setTimeout(() => reject(new Error('ETH balance timeout')), 8000))
          ]);
        } catch (balError) {
          console.warn('ETH balance load failed:', balError.message);
          ethBal = '0'; // Default fallback
        }

        try {
          tokenBal = await Promise.race([
            client.getTokenBalance(TOKEN_CONFIG.address, address, TOKEN_CONFIG.decimals),
            new Promise<string>((_, reject) => setTimeout(() => reject(new Error('Token balance timeout')), 8000))
          ]);
        } catch (balError) {
          console.warn('Token balance load failed:', balError.message);
          tokenBal = '0'; // Default fallback
        }

        setWalletAddress(address);
        setEthBalance(ethBal);
        setTokenBalance(tokenBal);
        setIsConnected(true);

        console.log('SDK initialized successfully');
        return; // Success, exit retry loop

      } catch (error) {
        console.error(`SDK initialization attempt ${attempt} failed:`, error.message);

        if (attempt < retries) {
          console.log(`Retrying in ${2 * attempt} seconds...`);
          await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
          continue;
        }

        // All retries failed - reset state
        console.error('All SDK initialization attempts failed');
        setSdk(null);
        setWalletAddress('');
        setEthBalance('0');
        setTokenBalance('0');
        setIsConnected(false);

        // Show user-friendly error
        setTxResult({
          hash: '',
          success: false,
          error: 'Failed to connect to network. Please check your connection and try again.'
        });
      }
    }
  };

  // Refresh balances with improved error handling
  const refreshBalances = async () => {
    if (!sdk || !walletAddress) return;

    try {
      // Use Promise.all with individual error handling to avoid one failure blocking the other
      const [ethResult, tokenResult] = await Promise.allSettled([
        Promise.race([
          sdk.getEthBalance(walletAddress),
          new Promise<string>((_, reject) => setTimeout(() => reject(new Error('ETH balance timeout')), 10000))
        ]),
        Promise.race([
          sdk.getTokenBalance(TOKEN_CONFIG.address, walletAddress, TOKEN_CONFIG.decimals),
          new Promise<string>((_, reject) => setTimeout(() => reject(new Error('Token balance timeout')), 10000))
        ])
      ]);

      if (ethResult.status === 'fulfilled') {
        setEthBalance(ethResult.value);
      } else {
        console.warn('ETH balance refresh failed:', ethResult.reason);
      }

      if (tokenResult.status === 'fulfilled') {
        setTokenBalance(tokenResult.value);
      } else {
        console.warn('Token balance refresh failed:', tokenResult.reason);
      }

    } catch (error) {
      console.error('Balance refresh error:', error);
      // Don't reset balances on error, keep showing last known values
    }
  };

  // Open account modal for wallet management
  const openAccountModal = () => {
    modal.open({ view: 'Account' });
  };

  // Listen for Reown AppKit events
  useEffect(() => {
    const unsubscribe = modal.subscribeState((state) => {
      if (state.open === false) {
        // Modal closed, check if still connected
        if (modal.getState().selectedNetworkId) {
          initializeSDK();
        } else {
          // User disconnected
          setSdk(null);
          setWalletAddress('');
          setEthBalance('0');
          setTokenBalance('0');
          setIsConnected(false);
          setAmount('');
          setQuote(null);
          setTxResult(null);
        }
      }
    });

    // Check initial connection state
    if (modal.getState().selectedNetworkId) {
      initializeSDK();
    }

    return () => {
      unsubscribe();
    };
  }, []);

  // Get quote when amount or mode changes
  useEffect(() => {
    if (!sdk || !amount || parseFloat(amount) <= 0) {
      setQuote(null);
      return;
    }

    const getQuote = async () => {
      setIsLoadingQuote(true);
      console.log('Getting quote:', { isBuyMode, amount, tokenAddress: TOKEN_CONFIG.address });

      try {
        let quoteResult: SwapQuote;

        // Add timeout to quote requests to prevent hanging
        const quotePromise = isBuyMode
          ? sdk.getBuyQuote(TOKEN_CONFIG.address, amount, TOKEN_CONFIG.decimals, TOKEN_CONFIG.symbol)
          : sdk.getSellQuote(TOKEN_CONFIG.address, amount, TOKEN_CONFIG.decimals, TOKEN_CONFIG.symbol);

        quoteResult = await Promise.race([
          quotePromise,
          new Promise<SwapQuote>((_, reject) =>
            setTimeout(() => reject(new Error('Quote request timeout')), 15000)
          )
        ]);

        console.log('Quote result:', quoteResult);
        setQuote(quoteResult);

        // Clear any previous error states
        if (txResult && !txResult.success) {
          setTxResult(null);
        }

      } catch (error) {
        console.error('Failed to get quote:', error);

        // Show user-friendly error for quote failures
        const errorMessage = error.message.includes('timeout')
          ? 'Network timeout - please try again'
          : error.message.includes('insufficient liquidity')
          ? 'Insufficient liquidity for this trade size'
          : 'Unable to get price quote - check network connection';

        setTxResult({
          hash: '',
          success: false,
          error: errorMessage
        });

        setQuote(null);
      } finally {
        setIsLoadingQuote(false);
      }
    };

    const debounceTimer = setTimeout(getQuote, 500);
    return () => clearTimeout(debounceTimer);
  }, [sdk, amount, isBuyMode, slippage]);

  // Execute trade with enhanced error handling
  const executeTrade = async () => {
    if (!sdk || !amount || !quote) return;

    setIsExecutingTrade(true);
    setTxResult(null);

    // Clear any existing error states
    console.log('Starting trade execution...');

    try {
      let result: SwapResult;

      // Execute trade with timeout protection
      const tradePromise = isBuyMode
        ? sdk.buyToken(TOKEN_CONFIG.address, amount, TOKEN_CONFIG.decimals, TOKEN_CONFIG.symbol)
        : sdk.sellToken(TOKEN_CONFIG.address, amount, TOKEN_CONFIG.decimals, TOKEN_CONFIG.symbol);

      result = await Promise.race([
        tradePromise,
        new Promise<SwapResult>((_, reject) =>
          setTimeout(() => reject(new Error('Transaction timeout - network may be congested')), 300000) // 5 minute timeout
        )
      ]);

      setTxResult(result);

      if (result.success) {
        // Refresh balances after successful trade
        try {
          await refreshBalances();
        } catch (balanceError) {
          console.warn('Balance refresh failed after trade:', balanceError);
          // Don't fail the trade success just because balance refresh failed
        }

        setAmount('');
        setQuote(null);
      }

    } catch (error) {
      console.error('Trade execution failed:', error);

      // Enhanced error messaging for users
      let userFriendlyMessage = 'Transaction failed';

      const errorMsg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();

      if (errorMsg.includes('timeout') || errorMsg.includes('network')) {
        userFriendlyMessage = 'Network timeout - please try again when network is less congested';
      } else if (errorMsg.includes('insufficient') && errorMsg.includes('balance')) {
        userFriendlyMessage = 'Insufficient balance for this transaction';
      } else if (errorMsg.includes('slippage') || errorMsg.includes('price')) {
        userFriendlyMessage = 'Price moved unfavorably - try increasing slippage tolerance';
      } else if (errorMsg.includes('gas')) {
        userFriendlyMessage = 'Transaction failed due to gas issues - try again with higher gas';
      } else if (errorMsg.includes('rejected') || errorMsg.includes('denied')) {
        userFriendlyMessage = 'Transaction rejected by user';
      } else if (errorMsg.includes('approval') || errorMsg.includes('allowance')) {
        userFriendlyMessage = 'Token approval required - please approve the token and try again';
      }

      setTxResult({
        hash: '',
        success: false,
        error: userFriendlyMessage
      });
    } finally {
      setIsExecutingTrade(false);
    }
  };

  if (!isConnected) {
    return (
      <div className="max-w-md mx-auto mt-8 p-6 bg-white rounded-lg shadow-lg">
        <h2 className="text-2xl font-bold mb-4 text-center">
          {TOKEN_CONFIG.symbol} Trading Widget
        </h2>
        <p className="text-gray-600 mb-4 text-center">
          Trade {TOKEN_CONFIG.symbol} against ETH with automatic tax collection
        </p>
        <button
          onClick={connectWallet}
          className="w-full bg-blue-500 hover:bg-blue-600 text-white font-bold py-2 px-4 rounded"
        >
          Connect Wallet
        </button>
        <p className="text-xs text-gray-500 text-center mt-2">
          Supports 300+ wallets via WalletConnect
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto mt-8 p-6 bg-white rounded-lg shadow-lg">
      <h2 className="text-2xl font-bold mb-4 text-center">
        {TOKEN_CONFIG.symbol} Trading
      </h2>

      {/* Wallet Management */}
      <div className="mb-4 p-3 bg-blue-50 rounded-lg border border-blue-200">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
            <span className="text-sm font-medium text-gray-700">
              Wallet Connected
            </span>
          </div>
          <button
            onClick={openAccountModal}
            className="text-xs px-3 py-1 bg-blue-500 text-white rounded hover:bg-blue-600 transition-colors"
            title="Manage wallet account"
          >
            Manage Wallet
          </button>
        </div>
      </div>

      {/* Balances */}
      <div className="mb-4 p-3 bg-gray-50 rounded">
        <div className="flex justify-between items-center mb-2">
          <span className="text-sm font-medium text-gray-700">Balances</span>
          <button
            onClick={refreshBalances}
            className="text-xs px-2 py-1 bg-gray-200 text-gray-700 rounded hover:bg-gray-300 transition-colors"
            title="Refresh balances"
          >
            ↻ Refresh
          </button>
        </div>
        <div className="flex justify-between text-sm">
          <span>ETH Balance:</span>
          <span>{parseFloat(ethBalance).toFixed(4)} ETH</span>
        </div>
        <div className="flex justify-between text-sm">
          <span>{TOKEN_CONFIG.symbol} Balance:</span>
          <span>{parseFloat(tokenBalance).toFixed(2)} {TOKEN_CONFIG.symbol}</span>
        </div>
      </div>

      {/* Buy/Sell Switch */}
      <div className="flex mb-4 bg-gray-100 rounded-lg p-1">
        <button
          onClick={() => setIsBuyMode(true)}
          className={`flex-1 py-2 px-4 rounded-md font-medium ${
            isBuyMode
              ? 'bg-green-500 text-white'
              : 'text-gray-600 hover:text-gray-800'
          }`}
        >
          Buy {TOKEN_CONFIG.symbol}
        </button>
        <button
          onClick={() => setIsBuyMode(false)}
          className={`flex-1 py-2 px-4 rounded-md font-medium ${
            !isBuyMode
              ? 'bg-red-500 text-white'
              : 'text-gray-600 hover:text-gray-800'
          }`}
        >
          Sell {TOKEN_CONFIG.symbol}
        </button>
      </div>

      {/* Amount Input */}
      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-700 mb-2">
          {isBuyMode ? `ETH Amount` : `${TOKEN_CONFIG.symbol} Amount`}
        </label>
        <input
          type="number"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder={isBuyMode ? "0.1" : "100"}
          className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
      </div>

      {/* Slippage Settings */}
      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Slippage Tolerance: {slippage}%
        </label>
        <div className="flex gap-2">
          {[0.1, 0.5, 1.0, 3.0].map((value) => (
            <button
              key={value}
              onClick={() => setSlippage(value)}
              className={`px-3 py-1 rounded text-sm ${
                slippage === value
                  ? 'bg-blue-500 text-white'
                  : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
              }`}
            >
              {value}%
            </button>
          ))}
        </div>
      </div>

      {/* Quote Display */}
      {isLoadingQuote && (
        <div className="mb-4 p-3 bg-blue-50 rounded">
          <div className="text-center text-blue-600">Getting quote...</div>
        </div>
      )}

      {quote && !isLoadingQuote && (
        <div className="mb-4 p-4 bg-gray-50 rounded-lg">
          <h3 className="font-semibold mb-2">Trade Estimate</h3>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span>You'll receive:</span>
              <span className="font-medium">
                {parseFloat(quote.outputAmount).toFixed(isBuyMode ? 2 : 6)}{' '}
                {isBuyMode ? TOKEN_CONFIG.symbol : 'ETH'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Minimum received:</span>
              <span>{parseFloat(quote.minimumOutput).toFixed(isBuyMode ? 2 : 6)}{' '}
                {isBuyMode ? TOKEN_CONFIG.symbol : 'ETH'}</span>
            </div>
            <div className="flex justify-between">
              <span>Tax (1%):</span>
              <span>{quote.taxAmount} ETH</span>
            </div>
            <div className="flex justify-between">
              <span>Gas estimate:</span>
              <span>{quote.gasEstimate} ETH</span>
            </div>

            {isBuyMode && (
              <>
                <div className="border-t pt-2 mt-2">
                  <div className="flex justify-between font-medium">
                    <span>Total ETH Required:</span>
                    <span>{(parseFloat(amount) + parseFloat(quote.taxAmount) + parseFloat(quote.gasEstimate)).toFixed(6)} ETH</span>
                  </div>
                  <div className="flex justify-between text-xs text-gray-600">
                    <span>({amount} trade + {quote.taxAmount} tax + {quote.gasEstimate} gas)</span>
                  </div>
                </div>

                {/* Balance Check Warning */}
                {parseFloat(ethBalance) < (parseFloat(amount) + parseFloat(quote.taxAmount) + parseFloat(quote.gasEstimate)) && (
                  <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded text-red-700">
                    <div className="text-xs font-medium">⚠️ Insufficient ETH Balance</div>
                    <div className="text-xs mt-1">
                      Need: {(parseFloat(amount) + parseFloat(quote.taxAmount) + parseFloat(quote.gasEstimate)).toFixed(6)} ETH<br/>
                      Have: {parseFloat(ethBalance).toFixed(6)} ETH<br/>
                      Short: {((parseFloat(amount) + parseFloat(quote.taxAmount) + parseFloat(quote.gasEstimate)) - parseFloat(ethBalance)).toFixed(6)} ETH
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

        </div>
      )}

      {/* Execute Button */}
      <button
        onClick={executeTrade}
        disabled={!quote || isLoadingQuote || isExecutingTrade || !amount ||
          (isBuyMode && quote && parseFloat(ethBalance) < (parseFloat(amount) + parseFloat(quote.taxAmount) + parseFloat(quote.gasEstimate)))}
        className={`w-full font-bold py-3 px-4 rounded-lg ${
          quote && !isLoadingQuote && !isExecutingTrade && amount &&
          (!isBuyMode || parseFloat(ethBalance) >= (parseFloat(amount) + parseFloat(quote.taxAmount) + parseFloat(quote.gasEstimate)))
            ? isBuyMode
              ? 'bg-green-500 hover:bg-green-600 text-white'
              : 'bg-red-500 hover:bg-red-600 text-white'
            : 'bg-gray-300 text-gray-500 cursor-not-allowed'
        }`}
      >
        {isExecutingTrade
          ? isBuyMode ? 'Processing Purchase...' : 'Processing Sale...'
          : isLoadingQuote
          ? 'Getting Quote...'
          : !quote || !amount
          ? `${isBuyMode ? 'Buy' : 'Sell'} ${TOKEN_CONFIG.symbol}`
          : (isBuyMode && quote && parseFloat(ethBalance) < (parseFloat(amount) + parseFloat(quote.taxAmount) + parseFloat(quote.gasEstimate)))
          ? 'Insufficient ETH Balance'
          : `${isBuyMode ? 'Buy' : 'Sell'} ${TOKEN_CONFIG.symbol}`
        }
      </button>

      {/* Transaction Result */}
      {txResult && (
        <div className={`mt-4 p-4 rounded-lg ${
          txResult.success ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'
        }`}>
          <h3 className={`font-semibold ${txResult.success ? 'text-green-800' : 'text-red-800'}`}>
            {txResult.success ? '✅ Transaction Successful!' : '❌ Transaction Failed'}
          </h3>

          {txResult.success ? (
            <div className="mt-2 space-y-1 text-sm text-green-700">
              <div>Tax paid: {txResult.taxAmount} ETH</div>
              <div>Net amount: {txResult.swapAmount} ETH</div>
              <a
                href={`https://etherscan.io/tx/${txResult.hash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 hover:text-blue-800 underline"
              >
                View on Etherscan →
              </a>
            </div>
          ) : (
            <div className="mt-2 text-sm text-red-700">
              {txResult.error}
            </div>
          )}
        </div>
      )}

      {/* Token Info */}
      <div className="mt-4 p-3 bg-gray-50 rounded text-xs text-gray-600">
        <div>Token: {TOKEN_CONFIG.address}</div>
        <div>Network: Ethereum Mainnet</div>
        <div>Tax: 1% on all trades</div>
      </div>
    </div>
  );
}

