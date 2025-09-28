import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import React, { useState } from "react";

import BuyToken from "./BuyToken";
import SellToken from "./SellToken";
import SwapWidget from "./SwapWidget";

interface TradeTokenProps {
  contractAddress: string;
  tokenData: any;
  onBalanceUpdate?: () => void;
  showCard?: boolean;
  title?: string;
  className?: string;
}

type TradeType = "buy" | "sell";

export default function TradeToken({
  contractAddress,
  tokenData,
  onBalanceUpdate,
  showCard = false,
  title,
  className = ""
}: TradeTokenProps) {
  const isBonded = tokenData?.bondingCurve;
  const [tradeType, setTradeType] = useState<TradeType>("buy");

  const isBuyMode = tradeType === "buy";
  const isSellMode = tradeType === "sell";

  const tradingContent = (
    <div className="space-y-4 md:space-y-6">
      {isBonded ? (
        <SwapWidget />
      ) : (
        <>
          <div className="flex rounded-lg bg-muted p-1 mt-5 sm:mx-0">
            <button
              onClick={() => setTradeType("buy")}
              className={`flex-1 rounded py-2 px-4 text-sm font-medium transition-colors ${
                isBuyMode ? "bg-green-500 text-white" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Buy
            </button>
            <button
              onClick={() => setTradeType("sell")}
              className={`flex-1 rounded py-2 px-4 text-sm font-medium transition-colors ${
                isSellMode ? "bg-red-500 text-white" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Sell
            </button>
          </div>

          {isBuyMode ? (
            <BuyToken
              contractAddress={contractAddress}
              tokenData={tokenData}
              onBalanceUpdate={onBalanceUpdate}
            />
          ) : (
            <SellToken
              contractAddress={contractAddress}
              tokenData={tokenData}
              onBalanceUpdate={onBalanceUpdate}
            />
          )}
        </>
      )}
    </div>
  );

  if (showCard) {
    return (
      <Card className={`min-w-0 ${className}`}>
        {title && (
          <CardHeader className="px-4 pb-4">
            <CardTitle className="text-center text-base">
              {title}
            </CardTitle>
          </CardHeader>
        )}
        <CardContent className={`space-y-4 px-4 ${title ? 'pt-0' : ''} min-w-0`}>
          {tradingContent}
        </CardContent>
      </Card>
    );
  }

  return tradingContent;
} 