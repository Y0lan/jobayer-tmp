import { calculateSellEth, getWalletButtonText } from "@/utils/constants";
import { useEffect, useState } from "react";

import { ApiServices } from "@/config/apis";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import SellTokenLoader from "./SellTokenLoader";
import clsx from "clsx";
import { getEthBalance } from "@/services/wallet.service";
import { sellToken } from "@/shared/sc.utils";
import { useAuthModal } from "@/hooks/useAuthModal";
import { useAuthStore } from "@/stores/authStore";
import { useToast } from "@/hooks/use-toast";

interface SellTokenProps {
  contractAddress: string;
  tokenData: any;
  onBalanceUpdate?: () => void;
}

export default function SellToken({ contractAddress, tokenData, onBalanceUpdate }: SellTokenProps) {
  const { isAuthenticated } = useAuthStore?.() ?? {};
  const { requireAuth } = useAuthModal();
  const { toast } = useToast?.() ?? {};
  
  const [amount, setAmount] = useState("1000000");
  const [tokenBalance, setTokenBalance] = useState("0");
  const [ethBalance, setEthBalance] = useState("0");
  const [slippage, setSlippage] = useState(5);
  
  // Sell modal states
  const [isLoading, setIsLoading] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [progress, setProgress] = useState(0);
  const [currentMessage, setCurrentMessage] = useState("");

  const fetchTokenBalance = async () => {
    if (!isAuthenticated || !contractAddress) {
      console.log("🚨 SellToken: Cannot fetch balance - isAuthenticated:", isAuthenticated, "contractAddress:", contractAddress);
      return;
    }
    
    console.log("🔍 SellToken: Fetching token balance for contract:", contractAddress);
    
    try {
      const response = await ApiServices.getUserTokenBalance(contractAddress);
      console.log("📡 SellToken: API response:", response);
      console.log("📡 SellToken: Response data structure:", {
        hasData: !!response?.data,
        hasDataData: !!response?.data?.data,
        hasDataBalance: !!response?.data?.balance,
        dataDataBalance: response?.data?.data?.balance,
        dataBalance: response?.data?.balance
      });
      
      const balance = response?.data?.data?.balance || response?.data?.balance || "0";
      console.log("💰 SellToken: Extracted balance:", balance, "type:", typeof balance);
      setTokenBalance(balance);
    } catch (error) {
      console?.error?.("❌ SellToken: Failed to fetch token balance:", error);
      setTokenBalance("0");
    }
  };

  const fetchEthBalance = async () => {
    if (!isAuthenticated) return;
    
    try {
      const balance = await getEthBalance();
      const ethBalanceInEth = parseInt(balance, 16) / Math.pow(10, 18);
      setEthBalance(ethBalanceInEth.toString());
    } catch (error) {
      console?.error?.("Failed to fetch ETH balance:", error);
      setEthBalance("0");
    }
  };

  const formatNumber = (value: number, options?: Intl.NumberFormatOptions) => {
    return new Intl.NumberFormat('en-US', options).format(value);
  };

  const formatCompactNumber = (value: number) => {
    return formatNumber(value, {
      notation: 'compact',
      maximumFractionDigits: 1
    });
  };

  const calculateEthReceived = (tokenAmount: number) => {
    if (!tokenData || tokenAmount <= 0) return 0;
    
    const ethReserve = parseFloat(String(tokenData?.lamportReserves ?? 0));
    const tokenReserve = parseFloat(String(tokenData?.tokenReserves ?? 0));
    
    return calculateSellEth(tokenAmount, ethReserve, tokenReserve);
  };

  const getReceivedAmount = () => {
    const amountValue = parseFloat(amount) || 0;
    const ethReceived = calculateEthReceived(amountValue);
    console?.log?.("Sell calculation:", { amountValue, ethReceived, tokenData });
    return formatNumber(ethReceived, {
      minimumFractionDigits: 8,
      maximumFractionDigits: 8
    });
  };

  const getExactAmount = () => {
    const amountValue = parseFloat(amount) || 0;
    const ethReceived = calculateEthReceived(amountValue);
    return formatNumber(ethReceived, {
      minimumFractionDigits: 8,
      maximumFractionDigits: 12
    });
  };

  const handleSell = async () => {
    const amountValue = parseFloat(amount);
    if (!amountValue || amountValue <= 0) return;

    setIsLoading(true);
    setCurrentStep(0);
    setProgress(0);
    setCurrentMessage("");

    try {
      // Step 1: Preparing Transaction
      setCurrentStep(1);
      setCurrentMessage("Validating sale amount and token balance...");
      setProgress(20);
      
      await new Promise(resolve => setTimeout(resolve, 1000)); // Small delay for UX

      // Step 2: Processing Sale
      setCurrentStep(2);
      setCurrentMessage("Executing blockchain transaction...");
      setProgress(40);

      const result = await sellToken?.(contractAddress, amount);

      // Step 3: Confirming Sale
      setCurrentStep(3);
      setCurrentMessage("Waiting for network confirmation...");
      setProgress(70);
      
      await new Promise(resolve => setTimeout(resolve, 1500)); // Wait for confirmation

      if (result) {
        // Step 4: Transferring ETH
        setCurrentStep(4);
        setCurrentMessage("Sending ETH to your wallet...");
        setProgress(90);
        
        await fetchTokenBalance();
        await fetchEthBalance();
        onBalanceUpdate?.();

        // Step 5: Complete
        setCurrentStep(5);
        setCurrentMessage("Sale completed successfully!");
        setProgress(100);
        
        await new Promise(resolve => setTimeout(resolve, 1000));

        const message = `Sold ${amount} tokens for ${getReceivedAmount()} ETH`;
        toast?.({
          title: "Sale Successful",
          description: `${message} tx hash: ${result?.hash}`,
          duration: 5000,
        });
      }
    } catch (error) {
      console?.error?.("Sell failed:", error);
      toast?.({
        title: "Sale Failed",
        description: "Transaction failed. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const setMaxAmount = () => {
    setAmount(tokenBalance);
  };

  const getQuickAmountButtons = () => {
    const balance = parseFloat(tokenBalance) || 0;
    return [
      { label: "25%", value: (balance * 0.25).toString() },
      { label: "50%", value: (balance * 0.5).toString() },
      { label: "75%", value: (balance * 0.75).toString() },
      { label: "100%", value: tokenBalance }
    ];
  };

  const isButtonActive = (buttonValue: string) => {
    const currentAmount = parseFloat(amount) || 0;
    const buttonAmount = parseFloat(buttonValue) || 0;
    return Math.abs(currentAmount - buttonAmount) < 0.001;
  };

  const getBalanceInfo = () => {
    return {
      label: "Available",
      balance: formatCompactNumber(parseFloat(tokenBalance)),
      unit: tokenData?.symbol
    };
  };

  const isInsufficientBalance = () => {
    const amountValue = parseFloat(amount);
    const balanceValue = parseFloat(tokenBalance);
    const isInsufficient = amountValue > balanceValue;
    
    console.log("🧮 SellToken: Balance validation:", {
      inputAmount: amount,
      parsedAmount: amountValue,
      tokenBalance: tokenBalance,
      parsedBalance: balanceValue,
      isInsufficient: isInsufficient,
      comparison: `${amountValue} > ${balanceValue} = ${isInsufficient}`
    });
    
    return isInsufficient;
  };

  const getButtonText = () => {
    console.log("🔘 SellToken: Getting button text - isAuthenticated:", isAuthenticated);
    
    if (!isAuthenticated) return 'Connect Wallet';
    
    const insufficient = isInsufficientBalance();
    console.log("🔘 SellToken: Button state - insufficient balance:", insufficient);
    
    if (insufficient) {
      return "Insufficient Token Balance";
    }
    return `Sell ${tokenData?.symbol}`;
  };

  useEffect(() => {
    console.log("🔄 SellToken: useEffect triggered - isAuthenticated:", isAuthenticated, "contractAddress:", contractAddress);
    fetchTokenBalance();
    fetchEthBalance();
  }, [isAuthenticated, contractAddress]);

  if (!isAuthenticated) {
    return (
      <div className="p-6 border-2 border-dashed border-muted-foreground/20 rounded-lg text-center">
        <h3 className="text-lg font-medium mb-2">Connect Wallet to Trade</h3>
        <p className="text-sm text-muted-foreground mb-4">
          Connect your wallet to buy and sell tokens on this platform.
        </p>
        <Button
          onClick={() => requireAuth({
            title: "Connect Wallet to Trade",
            description: "Connect your wallet to buy and sell tokens on this platform.",
            action: 'Connect Wallet',
          })}
          className="w-full"
        >
          {'Connect Wallet'}
        </Button>
      </div>
    );
  }

  const balanceInfo = getBalanceInfo();

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse"></div>
          <h3 className="text-lg font-semibold text-foreground">Sell {tokenData?.symbol}</h3>
        </div>
        
        <div className="space-y-3">
          <label className="text-sm font-medium text-foreground/80">Token Amount</label>
          <div className="relative group">
            <Input
              type="number"
              value={amount}
              onChange={(e) => {
                console?.log?.("Amount changed:", e.target.value);
                setAmount(e.target.value);
              }}
              className="pr-20 h-12 text-lg font-medium transition-all duration-200 group-hover:border-primary/50 focus:border-primary"
              step="1000"
              min="0"
              max={tokenBalance}
              placeholder="1000000"
            />
            <div className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">
              {tokenData?.symbol}
            </div>
          </div>
          
          <div className="flex justify-between items-center text-xs text-muted-foreground bg-muted/30 rounded-lg p-2">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1">
                <div className="w-1.5 h-1.5 bg-blue-500 rounded-full"></div>
                {balanceInfo.label}: {balanceInfo.balance} {balanceInfo.unit}
              </span>
              <button
                onClick={fetchTokenBalance}
                className="text-blue-500 hover:text-blue-600 transition-colors duration-200 p-1 rounded hover:bg-blue-500/10"
                title="Refresh balance"
              >
                ↻
              </button>
            </div>
            <button
              onClick={setMaxAmount}
              className="text-primary hover:text-primary/80 transition-colors duration-200 underline font-medium"
            >
              Max
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-3">
        {getQuickAmountButtons().map((button) => {
          const isActive = isButtonActive(button.value);
          return (
            <button
              key={button.label}
              type="button"
              onClick={() => {
                console?.log?.("Button clicked:", button.label, button.value);
                setAmount(button.value);
              }}
              className={clsx(
                "text-xs h-10 px-3 py-2 rounded-md border transition-all duration-200 font-medium",
                isActive 
                  ? 'bg-red-500/20 border-red-500/60 text-red-600' 
                  : 'bg-muted/30 hover:bg-red-500/20 hover:border-red-500/60 hover:text-red-600 border-red-500/20'
              )}
            >
              {button.label}
            </button>
          );
        })}
      </div>

      <div className="p-4 bg-gradient-to-r from-red-500/10 to-orange-500/10 rounded-xl border border-red-500/20">
        <div className="flex justify-between items-center">
          <span className="text-sm text-muted-foreground flex items-center gap-2">
            <div className="w-1.5 h-1.5 bg-red-500 rounded-full"></div>
            You'll receive:
          </span>
          <span className="font-semibold text-base text-red-600">
            {getReceivedAmount()} ETH
          </span>
        </div>
        {amount && !isNaN(parseFloat(amount)) && (
          <div className="mt-2 text-xs text-gray-500">
            Exact: {getExactAmount()} ETH
          </div>
        )}
      </div>

      <div className="flex justify-between items-center p-3 bg-muted/30 rounded-lg">
        <span className="text-sm font-medium text-foreground/80">Slippage:</span>
        <div className="flex items-center space-x-2">
          <Input
            type="number"
            value={slippage}
            onChange={(e) => setSlippage(parseInt(e.target.value) || 5)}
            className="w-16 text-center text-sm h-8"
            min="0"
            max="50"
          />
          <span className="text-sm font-medium">%</span>
        </div>
      </div>

      <Button
        className="w-full h-12 text-base font-semibold bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white shadow-lg hover:shadow-xl transition-all duration-200 transform hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
        disabled={!amount || parseFloat(amount) <= 0 || isInsufficientBalance() || isLoading}
        onClick={handleSell}
      >
        {getButtonText()}
      </Button>

      <SellTokenLoader
        isVisible={isLoading}
        tokenSymbol={tokenData?.symbol || "TOKEN"}
        amount={amount}
        expectedEth={getReceivedAmount()}
        currentStep={currentStep}
        progress={progress}
        currentMessage={currentMessage}
      />
    </div>
  );
} 