import { calculateBuyTokens, getWalletButtonText } from "@/utils/constants";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import BuyTokenLoader from "./BuyTokenLoader";
import { Input } from "@/components/ui/input";
import { buyToken } from "@/shared/sc.utils";
import { getEthBalance } from "@/services/wallet.service";
import { useAuthModal } from "@/hooks/useAuthModal";
import { useAuthStore } from "@/stores/authStore";
import { useToast } from "@/hooks/use-toast";

interface BuyTokenProps {
  contractAddress: string;
  tokenData: any;
  onBalanceUpdate?: () => void;
}

export default function BuyToken({ contractAddress, tokenData, onBalanceUpdate }: BuyTokenProps) {
  const { isAuthenticated } = useAuthStore?.() ?? {};
  const { requireAuth } = useAuthModal();
  const { toast } = useToast?.() ?? {};
  
  const [amount, setAmount] = useState("0.1");
  const [ethBalance, setEthBalance] = useState("0");
  const [slippage, setSlippage] = useState(5);
  
  // Buy modal states
  const [isLoading, setIsLoading] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [progress, setProgress] = useState(0);
  const [currentMessage, setCurrentMessage] = useState("");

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

  const calculateTokensReceived = (ethAmount: number) => {
    if (!tokenData || ethAmount <= 0) return 0;
    
    const ethReserve = parseFloat(String(tokenData?.lamportReserves ?? 0));
    const tokenReserve = parseFloat(String(tokenData?.tokenReserves ?? 0));
    
    return calculateBuyTokens(ethAmount, ethReserve, tokenReserve);
  };

  const getReceivedAmount = () => {
    const amountValue = parseFloat(amount) || 0;
    const tokensReceived = calculateTokensReceived(amountValue);
    return formatCompactNumber(tokensReceived);
  };

  const getExactAmount = () => {
    const amountValue = parseFloat(amount) || 0;
    const tokensReceived = calculateTokensReceived(amountValue);
    return formatNumber(tokensReceived);
  };

  const handleBuy = async () => {
    const amountValue = parseFloat(amount);
    if (!amountValue || amountValue <= 0) return;

    setIsLoading(true);
    setCurrentStep(0);
    setProgress(0);
    setCurrentMessage("");

    try {
      // Step 1: Preparing Transaction
      setCurrentStep(1);
      setCurrentMessage("Validating purchase amount and balance...");
      setProgress(20);
      
      await new Promise(resolve => setTimeout(resolve, 1000)); // Small delay for UX

      // Step 2: Processing Payment
      setCurrentStep(2);
      setCurrentMessage("Executing blockchain transaction...");
      setProgress(40);

      const result = await buyToken?.(contractAddress, amount);

      // Step 3: Confirming Purchase
      setCurrentStep(3);
      setCurrentMessage("Waiting for network confirmation...");
      setProgress(70);
      
      await new Promise(resolve => setTimeout(resolve, 1500)); // Wait for confirmation

      if (result) {
        // Step 4: Updating Balance
        setCurrentStep(4);
        setCurrentMessage("Syncing your token balance...");
        setProgress(90);
        
        await fetchEthBalance();
        onBalanceUpdate?.();

        // Step 5: Complete
        setCurrentStep(5);
        setCurrentMessage("Purchase completed successfully!");
        setProgress(100);
        
        await new Promise(resolve => setTimeout(resolve, 1000));

        const message = `Bought ${getReceivedAmount()} tokens for ${amount} ETH`;
        toast?.({
          title: "Purchase Successful",
          description: `${message} tx hash: ${result?.hash}`,
          duration: 5000,
        });
      }
    } catch (error) {
      console?.error?.("Buy failed:", error);
      toast?.({
        title: "Purchase Failed",
        description: "Transaction failed. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const setMaxAmount = () => {
    setAmount(ethBalance);
  };

  const getQuickAmountButtons = () => {
    return [
      { label: "0.01", value: "0.01" },
      { label: "0.1", value: "0.1" },
      { label: "0.5", value: "0.5" },
      { label: "1", value: "1" }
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
      balance: formatNumber(parseFloat(ethBalance), { notation: 'compact', maximumFractionDigits: 4 }),
      unit: "ETH"
    };
  };

  const isInsufficientBalance = () => {
    const amountValue = parseFloat(amount);
    return amountValue > parseFloat(ethBalance);
  };

  const getButtonText = () => {
    if (!isAuthenticated) return 'Connect Wallet';
    if (isInsufficientBalance()) {
      return "Insufficient ETH Balance";
    }
    return `Buy ${tokenData?.symbol}`;
  };

  useEffect(() => {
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
          <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
          <h3 className="text-lg font-semibold text-foreground">Buy {tokenData?.symbol}</h3>
        </div>
        
        <div className="space-y-3">
          <label className="text-sm font-medium text-foreground/80">ETH Amount</label>
          <div className="relative group">
            <Input
              type="number"
              value={amount}
              onChange={(e) => {
                console?.log?.("Amount changed:", e.target.value);
                setAmount(e.target.value);
              }}
              className="pr-16 h-12 text-lg font-medium transition-all duration-200 group-hover:border-primary/50 focus:border-primary"
              step="0.001"
              min="0"
              placeholder="0.1"
            />
            <div className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">
              ETH
            </div>
          </div>
          
          <div className="flex justify-between items-center text-xs text-muted-foreground bg-muted/30 rounded-lg p-2">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1">
                <div className="w-1.5 h-1.5 bg-blue-500 rounded-full"></div>
                {balanceInfo.label}: {balanceInfo.balance} {balanceInfo.unit}
              </span>
              <button
                onClick={fetchEthBalance}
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
            <Button
              key={button.label}
              variant="outline"
              size="sm"
              onClick={() => {
                console?.log?.("Button clicked:", button.label, button.value);
                setAmount(button.value);
              }}
              className={`text-xs h-10 transition-all duration-200 font-medium ${
                isActive 
                  ? 'bg-primary/20 border-primary/60 text-primary' 
                  : 'bg-muted/30 hover:bg-primary/20 hover:border-primary/60 hover:text-primary border-muted-foreground/30'
              }`}
            >
              {button.label}
            </Button>
          );
        })}
      </div>

      <div className="p-4 bg-gradient-to-r from-green-500/10 to-blue-500/10 rounded-xl border border-green-500/20">
        <div className="flex justify-between items-center flex-wrap">
          <span className="text-sm text-muted-foreground flex items-center gap-2">
            <div className="w-1.5 h-1.5 bg-green-500 rounded-full"></div>
            You'll receive:
          </span>
          <span className="font-semibold text-lg text-green-600">
            {getReceivedAmount()} {tokenData?.symbol}
          </span>
        </div>
        {amount && !isNaN(parseFloat(amount)) && (
          <div className="mt-2 text-xs text-gray-500">
            Exact: {getExactAmount()} {tokenData?.symbol}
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
        className="w-full h-12 text-base font-semibold bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white shadow-lg hover:shadow-xl transition-all duration-200 transform hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
        disabled={!amount || parseFloat(amount) <= 0 || isInsufficientBalance() || isLoading}
        onClick={handleBuy}
      >
        {getButtonText()}
      </Button>

      <BuyTokenLoader
        isVisible={isLoading}
        tokenSymbol={tokenData?.symbol || "TOKEN"}
        amount={amount}
        currentStep={currentStep}
        progress={progress}
        currentMessage={currentMessage}
      />
    </div>
  );
} 