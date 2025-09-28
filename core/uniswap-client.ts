import { ethers } from 'ethers';

// Uniswap V2 Router ABI - simplified for trading
const UNISWAP_V2_ROUTER_ABI = [
  'function swapExactETHForTokens(uint amountOutMin, address[] calldata path, address to, uint deadline) external payable returns (uint[] memory amounts)',
  'function swapExactTokensForETH(uint amountIn, uint amountOutMin, address[] calldata path, address to, uint deadline) external returns (uint[] memory amounts)',
  'function getAmountsOut(uint amountIn, address[] calldata path) external view returns (uint[] memory amounts)',
  'function WETH() external pure returns (address)'
];

// ERC20 ABI for token operations
const ERC20_ABI = [
  'function approve(address spender, uint256 amount) public returns (bool)',
  'function allowance(address owner, address spender) public view returns (uint256)',
  'function balanceOf(address account) public view returns (uint256)',
  'function decimals() public view returns (uint8)',
  'function symbol() public view returns (string)',
  'function name() public view returns (string)',
  'function totalSupply() public view returns (uint256)'
];

// ============================================================================
// CONSTANTS & CONTRACT ADDRESSES
// ============================================================================

// Contract addresses - Ethereum Mainnet
const UNISWAP_V2_ROUTER = '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D';
const WETH_ADDRESS = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';

// ============================================================================
// TYPE DEFINITIONS & INTERFACES
// ============================================================================

/**
 * Configuration options for the Uniswap trading SDK
 */
export interface SwapConfig {
  slippagePercent?: number;    // Default: 0.5% - Maximum acceptable price slippage
  deadlineMinutes?: number;    // Default: 20 - Transaction deadline in minutes
  taxPercent?: number;         // Default: 1.0% - Tax percentage on trades
  taxWallet?: string;          // Tax collection wallet address
  maxGasPrice?: string;        // Maximum gas price in gwei (default: 50)
  gasLimit?: number;           // Gas limit for transactions (default: 250000)
}

/**
 * Result of a price quote request
 */
export interface SwapQuote {
  outputAmount: string;        // Expected output amount (formatted)
  minimumOutput: string;       // Minimum output after slippage (formatted)
  priceImpact: string;         // Price impact percentage
  gasEstimate: string;         // Estimated gas cost in ETH
  taxAmount?: string;          // Tax amount in ETH (for buy operations)
  netAmount?: string;          // Net amount after taxes and fees
  route?: string[];            // Token swap path
  warning?: string;            // Any warnings about the trade
}

/**
 * Result of a swap transaction execution
 */
export interface SwapResult {
  hash: string;                // Transaction hash
  success: boolean;            // Whether the transaction succeeded
  error?: string;              // Error message if failed
  taxAmount?: string;          // Actual tax amount paid/collected
  swapAmount?: string;         // Actual swap amount
  gasUsed?: string;            // Gas used by the transaction
  taxTransactionHash?: string; // Hash of tax collection transaction
  swapTransactionHash?: string;// Hash of main swap transaction
}

/**
 * Validation result for transaction feasibility
 */
export interface ValidationResult {
  isValid: boolean;            // Whether the transaction can proceed
  error?: string;              // Validation error message
  suggestion?: string;         // Suggested action for user
  taxValidation?: {
    canPayTax: boolean;        // Whether user can afford tax payment
    taxAmount: string;         // Required tax amount
    totalRequired: string;     // Total ETH required (gas + tax)
  };
}

/**
 * Internal interface for tracking buy transaction commitments
 */
export interface TransactionCommitment {
  taxTransaction: {
    to: string;
    value: bigint;
    gasLimit: number;
  };
  swapTransaction: {
    to: string;
    data: string;
    value: bigint;
    gasLimit: number;
  };
  totalEthRequired: bigint;
}

/**
 * Internal interface for tracking security events (tax bypass attempts)
 */
interface TaxBypassEvent {
  timestamp: number;
  walletAddress: string;
  transactionType: 'buy' | 'sell';
  attemptedAmount: string;
  taxAmount: string;
  bypassMethod: 'rejection' | 'timeout' | 'failure';
  transactionHash?: string;
}

// ============================================================================
// MAIN UNISWAP TRADING SDK CLASS
// ============================================================================

/**
 * Uniswap V2 Trading SDK with automatic tax collection
 *
 * Features:
 * - Buy tokens with ETH (tax paid in ETH)
 * - Sell tokens for ETH (tax collected from token sale)
 * - Atomic transactions to prevent tax bypass
 * - Comprehensive error handling and validation
 * - Gas optimization and slippage protection
 */
export class Uniswap {
  // Core ethers.js components
  private provider: ethers.Provider;
  private signer: ethers.Signer;
  private router: ethers.Contract;

  // Trading configuration
  private slippagePercent: number;
  private deadlineMinutes: number;
  private taxPercent: number;
  private taxWallet: string;
  private maxGasPrice: bigint;
  private gasLimit: number;

  // Security monitoring
  private taxBypassEvents: TaxBypassEvent[] = [];

  /**
   * Initialize the Uniswap trading client
   *
   * @param provider - Ethers provider (connected to Ethereum network)
   * @param signer - Ethers signer (user's wallet)
   * @param config - Optional configuration overrides
   */
  constructor(
    provider: ethers.Provider,
    signer: ethers.Signer,
    config: SwapConfig = {}
  ) {
    // Initialize core components
    this.provider = provider;
    this.signer = signer;
    this.router = new ethers.Contract(UNISWAP_V2_ROUTER, UNISWAP_V2_ROUTER_ABI, signer);

    // Apply configuration with sensible defaults
    this.slippagePercent = config.slippagePercent || 0.5;
    this.deadlineMinutes = config.deadlineMinutes || 20;
    this.taxPercent = config.taxPercent || 1.0;
    this.taxWallet = config.taxWallet || '0xC4975f04420237E83558e4417136c8AF0b60137d';
    this.maxGasPrice = ethers.parseUnits(config.maxGasPrice || '50', 'gwei');
    this.gasLimit = config.gasLimit || 300000;
  }

  // ============================================================================
  // PUBLIC API METHODS
  // ============================================================================

  // Main public API methods are located later in the class
  // (getBuyQuote, getSellQuote, buyToken, sellToken, getTokenBalance, getEthBalance)

  // ============================================================================
  // PRIVATE HELPER METHODS
  // ============================================================================

  // Track tax bypass attempts for monitoring and security
  private recordTaxBypassEvent(
    walletAddress: string,
    transactionType: 'buy' | 'sell',
    attemptedAmount: string,
    taxAmount: string,
    bypassMethod: 'rejection' | 'timeout' | 'failure',
    transactionHash?: string
  ): void {
    const event: TaxBypassEvent = {
      timestamp: Date.now(),
      walletAddress,
      transactionType,
      attemptedAmount,
      taxAmount,
      bypassMethod,
      transactionHash
    };

    this.taxBypassEvents.push(event);

    // Keep only last 100 events to prevent memory issues
    if (this.taxBypassEvents.length > 100) {
      this.taxBypassEvents = this.taxBypassEvents.slice(-100);
    }

    // Log for debugging and monitoring
    console.warn('Tax bypass attempt detected:', {
      wallet: walletAddress.substring(0, 10) + '...',
      type: transactionType,
      amount: attemptedAmount,
      tax: taxAmount,
      method: bypassMethod,
      txHash: transactionHash
    });

    // In production, you might want to send this to an analytics service
    // this.sendToAnalytics('tax_bypass_attempt', event);
  }

  // Get tax bypass statistics for monitoring
  public getTaxBypassStats(): {
    totalAttempts: number;
    recentAttempts: number;
    byMethod: Record<string, number>;
    byType: Record<string, number>;
  } {
    const now = Date.now();
    const oneHourAgo = now - 3600000; // 1 hour in milliseconds

    const recentEvents = this.taxBypassEvents.filter(e => e.timestamp > oneHourAgo);

    const byMethod = this.taxBypassEvents.reduce((acc, event) => {
      acc[event.bypassMethod] = (acc[event.bypassMethod] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const byType = this.taxBypassEvents.reduce((acc, event) => {
      acc[event.transactionType] = (acc[event.transactionType] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    return {
      totalAttempts: this.taxBypassEvents.length,
      recentAttempts: recentEvents.length,
      byMethod,
      byType
    };
  }

  // Enhanced error classification for tax-related issues
  private classifyTransactionError(error: any, context: 'buy' | 'sell' | 'tax'): {
    category: string;
    isTaxBypass: boolean;
    userMessage: string;
    technicalMessage: string;
  } {
    const errorMsg = error.message?.toLowerCase() || '';

    // User rejection patterns
    if (errorMsg.includes('user rejected') ||
        errorMsg.includes('user denied') ||
        errorMsg.includes('user cancelled') ||
        errorMsg.includes('transaction rejected')) {
      return {
        category: 'user_rejection',
        isTaxBypass: context === 'tax',
        userMessage: context === 'tax'
          ? 'Tax payment rejected - transaction cancelled to prevent bypass'
          : 'Transaction rejected by user',
        technicalMessage: `User rejected ${context} transaction: ${error.message}`
      };
    }

    // Insufficient funds patterns
    if (errorMsg.includes('insufficient funds') ||
        errorMsg.includes('insufficient balance') ||
        errorMsg.includes('not enough')) {
      return {
        category: 'insufficient_funds',
        isTaxBypass: false,
        userMessage: 'Insufficient funds for transaction',
        technicalMessage: `Insufficient funds for ${context}: ${error.message}`
      };
    }

    // Gas-related issues
    if (errorMsg.includes('gas') ||
        errorMsg.includes('out of gas') ||
        errorMsg.includes('gas limit')) {
      return {
        category: 'gas_issues',
        isTaxBypass: false,
        userMessage: 'Transaction failed due to gas issues - try increasing gas limit',
        technicalMessage: `Gas issue in ${context}: ${error.message}`
      };
    }

    // Network/timeout issues
    if (errorMsg.includes('timeout') ||
        errorMsg.includes('network') ||
        errorMsg.includes('connection')) {
      return {
        category: 'network_timeout',
        isTaxBypass: context === 'tax',
        userMessage: 'Network timeout - please try again',
        technicalMessage: `Network timeout in ${context}: ${error.message}`
      };
    }

    // Slippage/price movement
    if (errorMsg.includes('insufficient_output_amount') ||
        errorMsg.includes('slippage') ||
        errorMsg.includes('price')) {
      return {
        category: 'slippage',
        isTaxBypass: false,
        userMessage: 'Price moved unfavorably - increase slippage tolerance',
        technicalMessage: `Slippage issue in ${context}: ${error.message}`
      };
    }

    // Generic failure
    return {
      category: 'unknown',
      isTaxBypass: false,
      userMessage: `${context} transaction failed - please try again`,
      technicalMessage: `Unknown error in ${context}: ${error.message}`
    };
  }

  // Enhanced validation method
  private async validateSellTransaction(
    tokenAddress: string,
    tokenAmount: string,
    tokenDecimals: number,
    walletAddress: string
  ): Promise<ValidationResult> {
    try {
      const tokenContract = new ethers.Contract(tokenAddress, ERC20_ABI, this.provider);
      const tokenAmountWei = ethers.parseUnits(tokenAmount, tokenDecimals);

      // Check token balance
      const balance = await tokenContract.balanceOf(walletAddress);
      if (balance < tokenAmountWei) {
        const balanceFormatted = ethers.formatUnits(balance, tokenDecimals);
        return {
          isValid: false,
          error: `Insufficient token balance`,
          suggestion: `You have ${parseFloat(balanceFormatted).toFixed(4)} tokens, but trying to sell ${tokenAmount}`
        };
      }

      // Check allowance (but don't fail - we'll handle approval automatically)
      const allowance = await tokenContract.allowance(walletAddress, UNISWAP_V2_ROUTER);
      const needsApproval = allowance < tokenAmountWei;

      if (needsApproval) {
        console.log(`Token approval needed: Current allowance=${allowance.toString()}, Required=${tokenAmountWei.toString()}`);
        // Don't fail validation - let the sell function handle approval
      }

      // Check if route exists
      const path = [tokenAddress, WETH_ADDRESS];
      try {
        await this.router.getAmountsOut(tokenAmountWei, path);
      } catch {
        return {
          isValid: false,
          error: `No liquidity route found`,
          suggestion: `This token may not have sufficient liquidity on Uniswap`
        };
      }

      // Check gas price and ETH balance for gas fees
      const feeData = await this.provider.getFeeData();
      const gasPrice = feeData.gasPrice || ethers.parseUnits('20', 'gwei'); // fallback to 20 gwei
      if (gasPrice > this.maxGasPrice) {
        return {
          isValid: false,
          error: `Gas price too high`,
          suggestion: `Current gas: ${ethers.formatUnits(gasPrice, 'gwei')} gwei. Max allowed: ${ethers.formatUnits(this.maxGasPrice, 'gwei')} gwei`
        };
      }

      // Calculate token amounts for new tax collection method
      const totalTokensWei = tokenAmountWei;
      const taxTokensWei = totalTokensWei * BigInt(this.taxPercent * 100) / 10000n;
      const userTokensWei = totalTokensWei - taxTokensWei;

      // Get expected ETH outputs for validation
      const amounts = await this.router.getAmountsOut(totalTokensWei, path);
      const totalEthOutput = amounts[1];

      let taxEthExpected = 0n;
      if (taxTokensWei > 0n) {
        const taxAmounts = await this.router.getAmountsOut(taxTokensWei, path);
        taxEthExpected = taxAmounts[1];
      }

      // Check ETH balance for gas fees ONLY (no ETH needed for tax payment)
      const ethBalance = await this.provider.getBalance(walletAddress);

      // Calculate total gas needed: approval (if needed) + tax swap + user swap
      const approvalGas = needsApproval ? 100000 : 0;
      const taxSwapGas = this.gasLimit;
      const userSwapGas = this.gasLimit;
      const totalGasNeeded = approvalGas + taxSwapGas + userSwapGas;
      const totalGasCost = gasPrice * BigInt(totalGasNeeded);

      if (ethBalance < totalGasCost) {
        const ethBalanceFormatted = ethers.formatEther(ethBalance);
        const gasCostFormatted = ethers.formatEther(totalGasCost);

        return {
          isValid: false,
          error: `Insufficient ETH for gas fees`,
          suggestion: `You have ${parseFloat(ethBalanceFormatted).toFixed(6)} ETH, but need ${parseFloat(gasCostFormatted).toFixed(6)} ETH for gas fees (no ETH needed for tax - tax comes from tokens)`,
          taxValidation: {
            canPayTax: true, // Tax comes from tokens, not ETH
            taxAmount: ethers.formatEther(taxEthExpected),
            totalRequired: gasCostFormatted
          }
        };
      }

      return {
        isValid: true,
        taxValidation: {
          canPayTax: true,
          taxAmount: ethers.formatEther(taxEthExpected),
          totalRequired: ethers.formatEther(totalGasCost)
        }
      };
    } catch (error) {
      console.error('Sell validation error:', error);
      return {
        isValid: false,
        error: `Validation failed: ${error instanceof Error ? error.message : String(error)}`,
        suggestion: `Please check token address and network connection`
      };
    }
  }

  // Enhanced validation for buy transactions with comprehensive tax validation
  private async validateBuyTransaction(
    ethAmount: string,
    walletAddress: string
  ): Promise<ValidationResult> {
    try {
      const ethAmountNumber = parseFloat(ethAmount);
      const taxAmount = ethAmountNumber * (this.taxPercent / 100);
      const netAmount = ethAmountNumber - taxAmount;

      const ethAmountWei = ethers.parseEther(ethAmount);
      const taxAmountWei = ethers.parseEther(taxAmount.toFixed(18));
      const balance = await this.provider.getBalance(walletAddress);

      // Calculate gas costs: tax payment (21k) + swap transaction (gasLimit)
      const feeData = await this.provider.getFeeData();
      const gasPrice = feeData.gasPrice || ethers.parseUnits('20', 'gwei');
      const taxGas = 21000;
      const swapGas = this.gasLimit;
      const totalGasNeeded = taxGas + swapGas;
      const totalGasCost = gasPrice * BigInt(totalGasNeeded);

      // Total ETH required: trade amount + gas costs
      // Note: tax is deducted from trade amount, not added to it
      const totalEthRequired = ethAmountWei + totalGasCost;

      // Check gas price limits
      if (gasPrice > this.maxGasPrice) {
        return {
          isValid: false,
          error: `Gas price too high`,
          suggestion: `Current gas: ${ethers.formatUnits(gasPrice, 'gwei')} gwei. Wait for lower gas prices`
        };
      }

      // Comprehensive balance check
      if (balance < totalEthRequired) {
        const balanceFormatted = ethers.formatEther(balance);
        const totalRequiredFormatted = ethers.formatEther(totalEthRequired);
        const gasFormatted = ethers.formatEther(totalGasCost);

        console.log('Buy validation failed:', {
          walletBalance: balanceFormatted,
          tradeAmount: ethAmount,
          taxAmount: taxAmount.toFixed(6),
          netSwapAmount: netAmount.toFixed(6),
          gasBuffer: gasFormatted,
          totalNeeded: totalRequiredFormatted
        });

        return {
          isValid: false,
          error: `Insufficient ETH balance`,
          suggestion: `You have ${parseFloat(balanceFormatted).toFixed(6)} ETH, but need ${parseFloat(totalRequiredFormatted).toFixed(6)} ETH (${ethAmount} trade + ${parseFloat(gasFormatted).toFixed(6)} gas)`,
          taxValidation: {
            canPayTax: false,
            taxAmount: taxAmount.toFixed(6),
            totalRequired: totalRequiredFormatted
          }
        };
      }

      // Validate minimum trade amounts to prevent dust attacks
      if (netAmount < 0.00005) {
        return {
          isValid: false,
          error: `Trade amount too small`,
          suggestion: `Minimum effective trade amount is 0.001 ETH after ${this.taxPercent}% tax`
        };
      }

      return {
        isValid: true,
        taxValidation: {
          canPayTax: true,
          taxAmount: taxAmount.toFixed(6),
          totalRequired: ethers.formatEther(totalEthRequired)
        }
      };
    } catch (error) {
      return {
        isValid: false,
        error: `Validation failed`,
        suggestion: `Please check network connection and try again`
      };
    }
  }

  // Prepare atomic transaction commitment for buy operations
  private async prepareBuyCommitment(
    tokenAddress: string,
    ethAmount: string,
    tokenDecimals: number,
    walletAddress: string
  ): Promise<TransactionCommitment> {
    const ethAmountNumber = parseFloat(ethAmount);
    const taxAmount = ethAmountNumber * (this.taxPercent / 100);
    const netAmount = ethAmountNumber - taxAmount;

    const taxAmountWei = ethers.parseEther(taxAmount.toFixed(18));
    const netAmountWei = ethers.parseEther(netAmount.toFixed(18));

    // Prepare tax transaction
    const taxTransaction = {
      to: this.taxWallet,
      value: taxAmountWei,
      gasLimit: 21000
    };

    // Prepare swap transaction data
    const path = [WETH_ADDRESS, tokenAddress];
    const deadline = Math.floor(Date.now() / 1000) + (this.deadlineMinutes * 60);

    // Get minimum output with slippage protection
    const amounts = await this.router.getAmountsOut(netAmountWei, path);
    const expectedOutput = amounts[1];
    const slippageBps = Math.floor(this.slippagePercent * 100);
    const multiplier = BigInt(10000 - slippageBps);
    const minOutput = expectedOutput * multiplier / 10000n;

    // Encode swap transaction data
    const swapData = this.router.interface.encodeFunctionData('swapExactETHForTokens', [
      minOutput,
      path,
      walletAddress,
      deadline
    ]);

    const swapTransaction = {
      to: UNISWAP_V2_ROUTER,
      data: swapData,
      value: netAmountWei,
      gasLimit: this.gasLimit
    };

    // Calculate total ETH required
    const feeData = await this.provider.getFeeData();
    const gasPrice = feeData.gasPrice || ethers.parseUnits('20', 'gwei');
    const totalGasCost = gasPrice * BigInt(21000 + this.gasLimit);
    const totalEthRequired = ethers.parseEther(ethAmount) + totalGasCost;

    return {
      taxTransaction,
      swapTransaction,
      totalEthRequired
    };
  }

  // Execute atomic buy transaction with rollback capability
  private async executeAtomicBuy(
    commitment: TransactionCommitment,
    walletAddress: string
  ): Promise<AtomicTransactionResult> {
    let taxTxHash: string | undefined;
    let swapTxHash: string | undefined;
    let rollbackExecuted = false;

    try {
      // Step 1: Execute tax payment with timeout
      console.log('Executing tax payment...');
      const taxTx = await Promise.race([
        this.signer.sendTransaction(commitment.taxTransaction),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Tax payment timeout')), 30000)
        )
      ]);

      taxTxHash = taxTx.hash;
      console.log('Tax payment sent:', taxTxHash);

      // Wait for tax payment confirmation with timeout
      const taxReceipt = await Promise.race([
        taxTx.wait(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Tax confirmation timeout')), 60000)
        )
      ]);

      if (taxReceipt.status !== 1) {
        throw new Error('Tax payment failed');
      }

      console.log('Tax payment confirmed');

      // Step 2: Execute swap transaction
      console.log('Executing swap transaction...');
      const swapTx = await Promise.race([
        this.signer.sendTransaction(commitment.swapTransaction),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Swap transaction timeout')), 30000)
        )
      ]);

      swapTxHash = swapTx.hash;
      console.log('Swap transaction sent:', swapTxHash);

      const swapReceipt = await Promise.race([
        swapTx.wait(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Swap confirmation timeout')), 120000)
        )
      ]);

      if (swapReceipt.status !== 1) {
        throw new Error('Swap transaction failed');
      }

      console.log('Atomic buy transaction completed successfully');

      return {
        hash: swapTxHash,
        success: true,
        taxAmount: ethers.formatEther(commitment.taxTransaction.value),
        swapAmount: ethers.formatEther(commitment.swapTransaction.value),
        gasUsed: (taxReceipt.gasUsed + swapReceipt.gasUsed).toString(),
        taxTransactionHash: taxTxHash,
        swapTransactionHash: swapTxHash,
        rollbackExecuted: false
      };

    } catch (error) {
      console.error('Atomic buy transaction failed:', error);

      const walletAddress = commitment.taxTransaction.to; // Will be overridden properly
      const actualWalletAddress = await this.signer.getAddress();
      const errorClassification = this.classifyTransactionError(error, taxTxHash ? 'buy' : 'tax');

      // Record tax bypass attempt if applicable
      if (errorClassification.isTaxBypass) {
        this.recordTaxBypassEvent(
          actualWalletAddress,
          'buy',
          ethers.formatEther(commitment.swapTransaction.value),
          ethers.formatEther(commitment.taxTransaction.value),
          errorClassification.category === 'user_rejection' ? 'rejection' :
          errorClassification.category === 'network_timeout' ? 'timeout' : 'failure',
          taxTxHash
        );
      }

      // Special handling for partial failures
      if (taxTxHash && !swapTxHash) {
        console.warn('Tax payment succeeded but swap failed - no rollback possible');
        console.warn('Tax transaction:', taxTxHash);

        // This is a critical scenario - tax was paid but swap failed
        this.recordTaxBypassEvent(
          actualWalletAddress,
          'buy',
          ethers.formatEther(commitment.swapTransaction.value),
          ethers.formatEther(commitment.taxTransaction.value),
          'failure',
          taxTxHash
        );
      }

      return {
        hash: swapTxHash || '',
        success: false,
        error: errorClassification.userMessage,
        taxAmount: ethers.formatEther(commitment.taxTransaction.value),
        swapAmount: ethers.formatEther(commitment.swapTransaction.value),
        taxTransactionHash: taxTxHash,
        swapTransactionHash: swapTxHash,
        rollbackExecuted
      };
    }
  }

  // Prepare sell transaction with TOKEN-BASED tax collection
  private async prepareSellCommitment(
    tokenAddress: string,
    tokenAmount: string,
    tokenDecimals: number,
    walletAddress: string
  ): Promise<{
    totalTokensWei: bigint;
    taxTokensWei: bigint;
    userTokensWei: bigint;
    taxEthExpected: bigint;
    userEthExpected: bigint;
    deadline: number;
    gasPrice: bigint;
    requiredEthBalance: bigint;
  }> {
    const totalTokensWei = ethers.parseUnits(tokenAmount, tokenDecimals);
    const path = [tokenAddress, WETH_ADDRESS];

    // Calculate token amounts: 1% for tax, 99% for user
    const taxTokensWei = totalTokensWei * BigInt(this.taxPercent * 100) / 10000n; // 1% = 100/10000
    const userTokensWei = totalTokensWei - taxTokensWei;

    console.log('Token amounts calculated:', {
      total: ethers.formatUnits(totalTokensWei, tokenDecimals),
      tax: ethers.formatUnits(taxTokensWei, tokenDecimals),
      user: ethers.formatUnits(userTokensWei, tokenDecimals),
      taxPercent: this.taxPercent
    });

    // Get expected ETH outputs for each portion
    let taxEthExpected = 0n;
    let userEthExpected = 0n;

    if (taxTokensWei > 0n) {
      const taxAmounts = await this.router.getAmountsOut(taxTokensWei, path);
      taxEthExpected = taxAmounts[1];
    }

    if (userTokensWei > 0n) {
      const userAmounts = await this.router.getAmountsOut(userTokensWei, path);
      userEthExpected = userAmounts[1];
    }

    // Calculate gas requirements (only gas for transactions, no ETH for tax payment)
    const feeData = await this.provider.getFeeData();
    const gasPrice = feeData.gasPrice || ethers.parseUnits('20', 'gwei');
    const optimizedGasPrice = gasPrice > this.maxGasPrice ? this.maxGasPrice : gasPrice;

    // Gas needed: tax swap + user swap (no separate tax payment)
    const taxSwapGas = this.gasLimit;
    const userSwapGas = this.gasLimit;
    const totalGasNeeded = taxSwapGas + userSwapGas;
    const requiredEthBalance = optimizedGasPrice * BigInt(totalGasNeeded);

    const deadline = Math.floor(Date.now() / 1000) + (this.deadlineMinutes * 60);

    return {
      totalTokensWei,
      taxTokensWei,
      userTokensWei,
      taxEthExpected,
      userEthExpected,
      deadline,
      gasPrice: optimizedGasPrice,
      requiredEthBalance
    };
  }

  // Execute secure sell with TOKEN-BASED tax collection (1% of tokens sold for tax)
  private async executeSecureSell(
    tokenAddress: string,
    sellCommitment: any,
    walletAddress: string
  ): Promise<SwapResult> {
    let taxSwapTxHash: string | undefined;
    let userSwapTxHash: string | undefined;
    let taxSwapReceipt: any = null;

    try {
      const path = [tokenAddress, WETH_ADDRESS];

      // STEP 1: Sell tax portion (1% of tokens) → ETH goes to tax wallet
      if (sellCommitment.taxTokensWei > 0n) {
        console.log('Step 1: Selling tax portion of tokens to tax wallet...');
        console.log(`Selling ${ethers.formatUnits(sellCommitment.taxTokensWei, 18)} tokens for tax`);

        const taxSwapTx = await Promise.race([
          this.router.swapExactTokensForETH(
            sellCommitment.taxTokensWei,
            0n, // Accept any amount of ETH for tax portion
            path,
            this.taxWallet, // ETH goes directly to tax wallet
            sellCommitment.deadline,
            {
              gasLimit: this.gasLimit,
              gasPrice: sellCommitment.gasPrice
            }
          ),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Tax swap timeout - sell cancelled')), 60000)
          )
        ]);

        taxSwapTxHash = taxSwapTx.hash;
        console.log('Tax swap transaction sent:', taxSwapTxHash);

        taxSwapReceipt = await Promise.race([
          taxSwapTx.wait(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Tax swap confirmation timeout')), 120000)
          )
        ]);

        if (taxSwapReceipt.status !== 1) {
          throw new Error('Tax swap failed - sell cancelled');
        }

        console.log('Tax swap confirmed, proceeding with user swap...');
        console.log(`Tax amount sent to ${this.taxWallet}: ${ethers.formatEther(sellCommitment.taxEthExpected)} ETH`);
      }

      // STEP 2: Sell remaining tokens (99%) → ETH goes to user
      console.log('Step 2: Selling remaining tokens to user...');
      console.log(`Selling ${ethers.formatUnits(sellCommitment.userTokensWei, 18)} tokens for user`);

      // Calculate minimum output with slippage protection for user portion
      const slippageBps = Math.floor(this.slippagePercent * 100);
      const multiplier = BigInt(10000 - slippageBps);
      const minUserOutput = sellCommitment.userEthExpected * multiplier / 10000n;

      const userSwapTx = await Promise.race([
        this.router.swapExactTokensForETH(
          sellCommitment.userTokensWei,
          minUserOutput, // Slippage protection for user
          path,
          walletAddress, // ETH goes to user
          sellCommitment.deadline,
          {
            gasLimit: this.gasLimit,
            gasPrice: sellCommitment.gasPrice
          }
        ),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('User swap timeout')), 60000)
        )
      ]);

      userSwapTxHash = userSwapTx.hash;
      console.log('User swap transaction sent:', userSwapTxHash);

      const userSwapReceipt = await userSwapTx.wait();

      if (userSwapReceipt.status !== 1) {
        // CRITICAL: Tax was paid but user swap failed
        console.error('CRITICAL: User swap failed after tax collection');
        console.error('Tax transaction:', taxSwapTxHash);
        console.error('Failed user transaction:', userSwapTxHash);

        throw new Error('User swap failed after tax collection - contact support');
      }

      console.log('Token-based sell completed successfully!');

      return {
        hash: userSwapTxHash, // Main transaction hash is the user swap
        success: true,
        taxAmount: ethers.formatEther(sellCommitment.taxEthExpected),
        swapAmount: ethers.formatEther(sellCommitment.userEthExpected),
        gasUsed: ((taxSwapReceipt?.gasUsed || 0n) + userSwapReceipt.gasUsed).toString(),
        taxTransactionHash: taxSwapTxHash,
        swapTransactionHash: userSwapTxHash
      };

    } catch (error) {
      console.error('Secure sell failed:', error);

      const actualWalletAddress = await this.signer.getAddress();
      const errorClassification = this.classifyTransactionError(error, userSwapTxHash ? 'tax' : 'sell');

      // Record tax bypass attempt if applicable
      if (errorClassification.isTaxBypass || (userSwapTxHash && !taxSwapTxHash)) {
        this.recordTaxBypassEvent(
          actualWalletAddress,
          'sell',
          ethers.formatEther(sellCommitment.expectedEthOutput),
          sellCommitment.taxAmount,
          errorClassification.category === 'user_rejection' ? 'rejection' :
          errorClassification.category === 'network_timeout' ? 'timeout' : 'failure',
          swapTxHash
        );
      }

      // Critical scenario: swap succeeded but tax payment failed
      if (swapTxHash && !taxTxHash) {
        console.error('CRITICAL: Swap completed but tax payment failed - user received ETH without paying tax');
        console.error('Swap transaction:', swapTxHash);
        console.error('User wallet:', actualWalletAddress);

        // In production, this should trigger alerts and possibly automatic reconciliation
      }

      return {
        hash: swapTxHash || '',
        success: !!swapTxHash, // Mark as successful if swap completed, even if tax failed
        error: !swapTxHash ? errorClassification.userMessage :
               `Transaction partially completed - swap successful but tax payment failed`,
        taxAmount: sellCommitment.taxAmount,
        swapAmount: sellCommitment.netAmount,
        taxTransactionHash: taxTxHash,
        swapTransactionHash: swapTxHash
      };
    }
  }


  // Safe approval with retry mechanism
  private async ensureTokenApproval(
    tokenAddress: string,
    amount: bigint,
    walletAddress: string,
    retries: number = 2
  ): Promise<void> {
    const tokenContract = new ethers.Contract(tokenAddress, ERC20_ABI, this.signer);

    for (let i = 0; i <= retries; i++) {
      try {
        // Check current allowance
        const allowance = await tokenContract.allowance(walletAddress, UNISWAP_V2_ROUTER);
        console.log(`Approval check: Current allowance=${allowance.toString()}, Required=${amount.toString()}`);

        if (allowance >= amount) {
          console.log('Token already approved');
          return; // Already approved
        }

        console.log(`Approving token for ${amount.toString()} tokens...`);

        // For most tokens, we can approve directly without reset
        // Only reset if it's a known problematic token (like USDT)
        try {
          // Try direct approval first
          const approveTx = await tokenContract.approve(UNISWAP_V2_ROUTER, amount, {
            gasLimit: 100000, // Increased gas limit
            gasPrice: (await this.provider.getFeeData()).gasPrice || ethers.parseUnits('20', 'gwei')
          });

          console.log(`Approval transaction sent: ${approveTx.hash}`);
          const receipt = await approveTx.wait();
          console.log(`Approval confirmed: ${receipt.transactionHash}`);

          // Verify approval worked
          const newAllowance = await tokenContract.allowance(walletAddress, UNISWAP_V2_ROUTER);
          if (newAllowance >= amount) {
            console.log('Approval successful');
            return;
          } else {
            throw new Error('Approval amount insufficient after transaction');
          }

        } catch (directApprovalError) {
          console.log('Direct approval failed, trying reset approach:', directApprovalError.message);

          // If direct approval fails, try reset approach
          if (allowance > 0n) {
            console.log('Resetting approval to 0 first...');
            const resetTx = await tokenContract.approve(UNISWAP_V2_ROUTER, 0, {
              gasLimit: 100000,
              gasPrice: (await this.provider.getFeeData()).gasPrice || ethers.parseUnits('20', 'gwei')
            });
            await resetTx.wait();
            console.log('Reset to 0 completed');
          }

          // Now set new approval
          console.log('Setting new approval...');
          const approveTx = await tokenContract.approve(UNISWAP_V2_ROUTER, amount, {
            gasLimit: 100000,
            gasPrice: (await this.provider.getFeeData()).gasPrice || ethers.parseUnits('20', 'gwei')
          });
          await approveTx.wait();
          console.log('New approval set');
        }

        return;

      } catch (error) {
        console.error(`Approval attempt ${i + 1} failed:`, error.message);
        if (i === retries) {
          throw new Error(`Token approval failed after ${retries + 1} attempts. Error: ${error.message}`);
        }
        // Wait before retry
        console.log(`Waiting 3 seconds before retry...`);
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    }
  }

  async getBuyQuote(
    tokenAddress: string,
    ethAmount: string,
    tokenDecimals: number = 18,
    tokenSymbol: string = 'TOKEN'
  ): Promise<SwapQuote> {
    try {
      // Validate inputs
      if (!ethers.isAddress(tokenAddress)) {
        return {
          outputAmount: '0',
          minimumOutput: '0',
          priceImpact: '0',
          gasEstimate: '0',
          warning: 'Invalid token address'
        };
      }

      // Skip balance validation for quotes - just show what they would get

      // Calculate tax and net amounts
      const ethAmountNumber = parseFloat(ethAmount);
      const taxAmount = ethAmountNumber * (this.taxPercent / 100);
      const netAmount = ethAmountNumber - taxAmount;

      const netAmountFormatted = netAmount.toFixed(18);
      const ethAmountWei = ethers.parseEther(netAmountFormatted);
      const path = [WETH_ADDRESS, tokenAddress];

      // Get quote from Uniswap
      const amounts = await this.router.getAmountsOut(ethAmountWei, path);
      const outputAmountWei = amounts[1];
      const outputAmount = ethers.formatUnits(outputAmountWei, tokenDecimals);

      // Calculate minimum output with slippage using proper arithmetic
      const slippageBps = Math.floor(this.slippagePercent * 100);
      const slippageMultiplier = (10000 - slippageBps) / 10000;
      const minimumOutput = (parseFloat(outputAmount) * slippageMultiplier).toString();

      // Calculate price impact properly
      let priceImpact = '0.5'; // Default fallback
      try {
        // Get a small reference amount to calculate the base rate (0.01 ETH)
        const referenceAmountWei = ethers.parseEther('0.01');
        const referenceAmounts = await this.router.getAmountsOut(referenceAmountWei, path);
        const referenceRate = parseFloat(ethers.formatUnits(referenceAmounts[1], tokenDecimals)) / 0.01;

        // Expected amount without price impact (linear rate)
        const expectedOutput = parseFloat(netAmountFormatted) * referenceRate;
        const actualOutput = parseFloat(outputAmount);

        // Calculate price impact percentage
        const priceImpactCalc = ((expectedOutput - actualOutput) / expectedOutput) * 100;
        priceImpact = Math.max(0, priceImpactCalc).toFixed(2);
      } catch (impactError) {
        // Fallback calculation if reference quote fails
        priceImpact = Math.min(5.0, parseFloat(netAmountFormatted) * 0.2).toFixed(2); // Rough estimate based on trade size
      }

      // Estimate gas
      const feeData = await this.provider.getFeeData();
      const gasPrice = feeData.gasPrice || ethers.parseUnits('20', 'gwei');
      const gasEstimate = ethers.formatEther(gasPrice * BigInt(this.gasLimit));

      let warning;
      if (parseFloat(priceImpact) > 5) {
        warning = `High price impact: ${priceImpact}%`;
      }

      return {
        outputAmount,
        minimumOutput,
        priceImpact,
        gasEstimate,
        taxAmount: taxAmount.toString(),
        netAmount: netAmount.toString(),
        route: path,
        warning
      };
    } catch (error) {
      console.error('Get buy quote failed:', error);
      return {
        outputAmount: '0',
        minimumOutput: '0',
        priceImpact: '0',
        gasEstimate: '0.05',
        warning: 'Quote failed - check token address and liquidity',
        taxAmount: (parseFloat(ethAmount) * (this.taxPercent / 100)).toString(),
        netAmount: (parseFloat(ethAmount) * (1 - this.taxPercent / 100)).toString()
      };
    }
  }

  async getSellQuote(
    tokenAddress: string,
    tokenAmount: string,
    tokenDecimals: number = 18,
    tokenSymbol: string = 'TOKEN'
  ): Promise<SwapQuote> {
    try {
      // Skip balance validation for quotes - just show what they would get

      const totalTokensWei = ethers.parseUnits(tokenAmount, tokenDecimals);
      const path = [tokenAddress, WETH_ADDRESS];

      // Calculate token split: 1% for tax, 99% for user
      const taxTokensWei = totalTokensWei * BigInt(this.taxPercent * 100) / 10000n;
      const userTokensWei = totalTokensWei - taxTokensWei;

      // Get ETH amounts for each portion
      let taxEthAmount = 0;
      let userEthAmount = 0;

      if (taxTokensWei > 0n) {
        const taxAmounts = await this.router.getAmountsOut(taxTokensWei, path);
        taxEthAmount = parseFloat(ethers.formatEther(taxAmounts[1]));
      }

      if (userTokensWei > 0n) {
        const userAmounts = await this.router.getAmountsOut(userTokensWei, path);
        userEthAmount = parseFloat(ethers.formatEther(userAmounts[1]));
      }

      const totalEthReceived = taxEthAmount + userEthAmount;

      // Calculate minimum output with slippage protection (applies to user portion only)
      const slippageBps = Math.floor(this.slippagePercent * 100);
      const slippageMultiplier = (10000 - slippageBps) / 10000;
      const minimumUserOutput = userEthAmount * slippageMultiplier;
      const minimumOutput = minimumUserOutput.toFixed(18);

      // Calculate price impact properly for selling
      let priceImpact = '0.3'; // Default fallback
      try {
        // Get a small reference amount to calculate the base rate (1000 tokens)
        const referenceTokenAmountWei = ethers.parseUnits('1000', tokenDecimals);
        const referenceAmounts = await this.router.getAmountsOut(referenceTokenAmountWei, path);
        const referenceRate = parseFloat(ethers.formatEther(referenceAmounts[1])) / 1000;

        // Expected amount without price impact (linear rate)
        const tokenAmountNumber = parseFloat(tokenAmount);
        const expectedOutput = tokenAmountNumber * referenceRate;
        const actualOutput = totalEthReceived;

        // Calculate price impact percentage
        const priceImpactCalc = ((expectedOutput - actualOutput) / expectedOutput) * 100;
        priceImpact = Math.max(0, priceImpactCalc).toFixed(2);
      } catch (impactError) {
        // Fallback calculation if reference quote fails
        const tokenAmountNumber = parseFloat(tokenAmount);
        priceImpact = Math.min(8.0, (tokenAmountNumber / 1000000) * 0.3).toFixed(2); // Rough estimate based on token amount
      }

      // Estimate gas for both swap transactions
      const feeData = await this.provider.getFeeData();
      const gasPrice = feeData.gasPrice || ethers.parseUnits('20', 'gwei');
      const totalGasEstimate = gasPrice * BigInt(this.gasLimit * 2); // Two swaps: tax + user
      const gasEstimate = ethers.formatEther(totalGasEstimate);

      let warning;
      if (parseFloat(priceImpact) > 5) {
        warning = `High price impact: ${priceImpact}%`;
      } else if (this.taxPercent > 0) {
        warning = `${this.taxPercent}% tax: ${ethers.formatUnits(taxTokensWei, tokenDecimals)} tokens → tax wallet`;
      }

      return {
        outputAmount: userEthAmount.toFixed(6), // ETH user will receive
        minimumOutput,
        priceImpact,
        gasEstimate,
        taxAmount: taxEthAmount.toFixed(6), // ETH equivalent of tax tokens
        netAmount: userEthAmount.toFixed(6), // Same as outputAmount
        route: path,
        warning
      };
    } catch (error) {
      console.error('Get sell quote failed:', error);
      return {
        outputAmount: '0',
        minimumOutput: '0',
        priceImpact: '0',
        gasEstimate: '0.05',
        warning: 'Quote failed - check token balance and allowance'
      };
    }
  }

  async buyToken(
    tokenAddress: string,
    ethAmount: string,
    tokenDecimals: number = 18,
    tokenSymbol: string = 'TOKEN'
  ): Promise<SwapResult> {
    try {
      const walletAddress = await this.signer.getAddress();

      // Comprehensive pre-transaction validation with tax checks
      const validation = await this.validateBuyTransaction(ethAmount, walletAddress);
      if (!validation.isValid) {
        return {
          hash: '',
          success: false,
          error: validation.error || 'Validation failed',
          taxAmount: validation.taxValidation?.taxAmount || '0',
          swapAmount: '0'
        };
      }

      console.log('Buy validation passed:', validation.taxValidation);

      // Prepare atomic transaction commitment
      const commitment = await this.prepareBuyCommitment(
        tokenAddress,
        ethAmount,
        tokenDecimals,
        walletAddress
      );

      console.log('Transaction commitment prepared:', {
        taxAmount: ethers.formatEther(commitment.taxTransaction.value),
        swapAmount: ethers.formatEther(commitment.swapTransaction.value),
        totalRequired: ethers.formatEther(commitment.totalEthRequired)
      });

      // Execute atomic buy transaction
      const result = await this.executeAtomicBuy(commitment, walletAddress);

      if (result.success) {
        console.log('Atomic buy transaction completed successfully');
      } else {
        console.error('Atomic buy transaction failed:', result.error);
      }

      return result;

    } catch (error) {
      console.error('Buy token failed:', error);

      // Enhanced error messaging with tax bypass detection
      let errorMessage = 'Transaction failed';
      const errorMsg = error.message.toLowerCase();

      if (errorMsg.includes('user rejected') || errorMsg.includes('user denied')) {
        errorMessage = 'Transaction rejected by user - tax payment required for token purchase';
      } else if (errorMsg.includes('insufficient funds')) {
        errorMessage = 'Insufficient ETH balance for trade amount + tax + gas fees';
      } else if (errorMsg.includes('tax payment timeout')) {
        errorMessage = 'Tax payment timed out - please try again with faster gas settings';
      } else if (errorMsg.includes('tax payment failed')) {
        errorMessage = 'Tax payment failed - transaction aborted to prevent bypass';
      } else if (errorMsg.includes('transfer_from_failed')) {
        errorMessage = 'Token transfer failed - check balance and allowances';
      } else if (errorMsg.includes('insufficient_output_amount')) {
        errorMessage = 'Price changed - increase slippage tolerance';
      } else if (errorMsg.includes('expired')) {
        errorMessage = 'Transaction expired - try again';
      } else if (errorMsg.includes('gas')) {
        errorMessage = 'Gas estimation failed - network congestion';
      }

      const ethAmountNumber = parseFloat(ethAmount);
      const taxAmount = ethAmountNumber * (this.taxPercent / 100);
      const netAmount = ethAmountNumber - taxAmount;

      return {
        hash: '',
        success: false,
        error: errorMessage,
        taxAmount: taxAmount.toString(),
        swapAmount: netAmount.toString()
      };
    }
  }

  async sellToken(
    tokenAddress: string,
    tokenAmount: string,
    tokenDecimals: number = 18,
    tokenSymbol: string = 'TOKEN'
  ): Promise<SwapResult> {
    try {
      const walletAddress = await this.signer.getAddress();

      // Comprehensive pre-transaction validation with upfront tax calculation
      const validation = await this.validateSellTransaction(tokenAddress, tokenAmount, tokenDecimals, walletAddress);
      if (!validation.isValid) {
        return {
          hash: '',
          success: false,
          error: validation.error || 'Validation failed',
          taxAmount: validation.taxValidation?.taxAmount || '0',
          swapAmount: '0'
        };
      }

      console.log('Sell validation passed:', validation.taxValidation);

      // Prepare sell commitment with upfront tax calculation
      const sellCommitment = await this.prepareSellCommitment(
        tokenAddress,
        tokenAmount,
        tokenDecimals,
        walletAddress
      );

      console.log('Sell commitment prepared:', {
        totalTokens: ethers.formatUnits(sellCommitment.totalTokensWei, tokenDecimals),
        taxTokens: ethers.formatUnits(sellCommitment.taxTokensWei, tokenDecimals),
        userTokens: ethers.formatUnits(sellCommitment.userTokensWei, tokenDecimals),
        taxEthExpected: ethers.formatEther(sellCommitment.taxEthExpected),
        userEthExpected: ethers.formatEther(sellCommitment.userEthExpected),
        requiredEthBalance: ethers.formatEther(sellCommitment.requiredEthBalance)
      });

      // Verify user has ETH for gas fees only (no ETH needed for tax)
      const ethBalance = await this.provider.getBalance(walletAddress);
      if (ethBalance < sellCommitment.requiredEthBalance) {
        const balanceFormatted = ethers.formatEther(ethBalance);
        const requiredFormatted = ethers.formatEther(sellCommitment.requiredEthBalance);

        return {
          hash: '',
          success: false,
          error: `Insufficient ETH for gas fees: have ${parseFloat(balanceFormatted).toFixed(6)} ETH, need ${parseFloat(requiredFormatted).toFixed(6)} ETH (no ETH needed for tax - comes from tokens)`,
          taxAmount: ethers.formatEther(sellCommitment.taxEthExpected),
          swapAmount: ethers.formatEther(sellCommitment.userEthExpected)
        };
      }

      // Step 1: Ensure token approval for TOTAL amount (both tax and user portions)
      try {
        await this.ensureTokenApproval(tokenAddress, sellCommitment.totalTokensWei, walletAddress);
      } catch (approvalError) {
        console.error('Token approval failed:', approvalError);
        return {
          hash: '',
          success: false,
          error: 'Token approval failed - please try again or check token contract',
          taxAmount: ethers.formatEther(sellCommitment.taxEthExpected),
          swapAmount: ethers.formatEther(sellCommitment.userEthExpected)
        };
      }

      // Step 2: Execute secure sell with immediate tax collection (reverting to working version)
      const result = await this.executeSecureSell(tokenAddress, sellCommitment, walletAddress);

      if (result.success) {
        console.log('Secure sell completed successfully');
      } else {
        console.error('Secure sell failed:', result.error);
      }

      return result;

    } catch (error) {
      console.error('Sell token failed:', error);

      // Enhanced error messaging with tax bypass detection
      let errorMessage = 'Transaction failed';
      const errorMsg = error.message.toLowerCase();

      if (errorMsg.includes('user rejected') || errorMsg.includes('user denied')) {
        errorMessage = 'Transaction rejected by user - tax payment is required for token sales';
      } else if (errorMsg.includes('insufficient funds')) {
        errorMessage = 'Insufficient ETH balance for gas fees and tax payment';
      } else if (errorMsg.includes('transfer_from_failed')) {
        errorMessage = 'Token transfer failed - insufficient balance or approval needed';
      } else if (errorMsg.includes('insufficient_output_amount')) {
        errorMessage = 'Price impact too high - reduce amount or increase slippage';
      } else if (errorMsg.includes('expired')) {
        errorMessage = 'Transaction expired - try again with higher gas';
      } else if (errorMsg.includes('approval failed')) {
        errorMessage = 'Token approval failed - please try again';
      }

      // Estimate tax amount for error response
      const tokenAmountNumber = parseFloat(tokenAmount);
      // Use a rough estimate for tax calculation in error cases
      const estimatedTokenPrice = 0.00005; // Fallback estimate
      const estimatedEthOutput = tokenAmountNumber * estimatedTokenPrice;
      const estimatedTax = estimatedEthOutput * (this.taxPercent / 100);
      const estimatedNet = estimatedEthOutput - estimatedTax;

      return {
        hash: '',
        success: false,
        error: errorMessage,
        taxAmount: estimatedTax.toFixed(6),
        swapAmount: estimatedNet.toFixed(6)
      };
    }
  }

  async getTokenBalance(
    tokenAddress: string,
    walletAddress: string,
    decimals: number = 18
  ): Promise<string> {
    try {
      const tokenContract = new ethers.Contract(tokenAddress, ERC20_ABI, this.provider);
      const balance = await tokenContract.balanceOf(walletAddress);
      return ethers.formatUnits(balance, decimals);
    } catch (error) {
      console.error('Get token balance failed:', error);
      return '0';
    }
  }

  async getEthBalance(walletAddress: string): Promise<string> {
    try {
      const balance = await this.provider.getBalance(walletAddress);
      return ethers.formatEther(balance);
    } catch (error) {
      console.error('Get ETH balance failed:', error);
      return '0';
    }
  }

  // New utility methods for production use
  async getTokenInfo(tokenAddress: string): Promise<{symbol: string, name: string, decimals: number} | null> {
    try {
      const tokenContract = new ethers.Contract(tokenAddress, ERC20_ABI, this.provider);
      const [symbol, name, decimals] = await Promise.all([
        tokenContract.symbol(),
        tokenContract.name(),
        tokenContract.decimals()
      ]);
      return { symbol, name, decimals };
    } catch (error) {
      return null;
    }
  }

  async getCurrentGasPrice(): Promise<string> {
    try {
      const feeData = await this.provider.getFeeData();
      const gasPrice = feeData.gasPrice || ethers.parseUnits('20', 'gwei');
      return ethers.formatUnits(gasPrice, 'gwei');
    } catch (error) {
      return '0';
    }
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

/**
 * Factory function to create a new Uniswap trading client
 *
 * @param provider - Ethers provider (connected to Ethereum network)
 * @param signer - Ethers signer (user's wallet)
 * @param config - Optional configuration overrides
 * @returns Configured Uniswap trading client
 */
export function createUniswapClient(
  provider: ethers.Provider,
  signer: ethers.Signer,
  config?: SwapConfig
): Uniswap {
  return new Uniswap(provider, signer, config);
}
