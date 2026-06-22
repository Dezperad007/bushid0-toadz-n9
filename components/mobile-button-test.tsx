"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"

export function MobileButtonTest() {
  const [screenWidth, setScreenWidth] = useState(375) // iPhone default

  const buttonTexts = [
    { text: "Reveal", subtitle: "• With Balances" },
    { text: "Spread Toad Lore", subtitle: "" },
    { text: "🎲 Claim Random Element", subtitle: "🔵🍃🔺🌀" },
    { text: "SuperToby🌐", subtitle: "" },
    { text: "➕ Add Mini App 🗝️", subtitle: "" },
    { text: "Bushid0 Toadz", subtitle: "" },
  ]

  const screenSizes = [
    { name: "iPhone SE", width: 320 },
    { name: "iPhone 12", width: 375 },
    { name: "iPhone 12 Pro Max", width: 428 },
    { name: "Android Small", width: 360 },
    { name: "Tablet", width: 768 },
  ]

  return (
    <div className="min-h-screen bg-black text-white p-4">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-2xl font-bold mb-6 text-center">📱 Mobile Button Test</h1>

        {/* Screen Size Selector */}
        <div className="mb-6">
          <h2 className="text-lg font-semibold mb-3">Select Screen Size:</h2>
          <div className="flex flex-wrap gap-2">
            {screenSizes.map((size) => (
              <Button
                key={size.width}
                onClick={() => setScreenWidth(size.width)}
                className={`text-xs ${screenWidth === size.width ? "bg-blue-600" : "bg-gray-600"} hover:bg-blue-700`}
              >
                {size.name} ({size.width}px)
              </Button>
            ))}
          </div>
        </div>

        {/* Mobile Preview */}
        <div className="flex justify-center mb-6">
          <div
            className="bg-[#001F3F] border-2 border-[#7B61FF] rounded-lg p-4 text-white"
            style={{ width: `${screenWidth}px`, maxWidth: "100%" }}
          >
            <h3 className="text-lg font-bold mb-4 text-center">🔵🟧🍃🌀🗝️ Toad Tracker</h3>

            <div className="space-y-3">
              {buttonTexts.map((btn, index) => (
                <div key={index}>
                  <Button
                    className="w-full bg-[#7B61FF] hover:bg-[#1652F0] text-white transition-all duration-200 text-sm py-2 px-2"
                    style={{ fontSize: screenWidth < 360 ? "12px" : "14px" }}
                  >
                    <span className="truncate">
                      {btn.text}
                      {btn.subtitle && <span className="text-xs opacity-75">{btn.subtitle}</span>}
                    </span>
                  </Button>

                  {/* Text length indicator */}
                  <div className="text-xs text-gray-400 mt-1 text-center">
                    {btn.text.length} chars
                    {btn.text.length > 20 && <span className="text-yellow-400"> (Long)</span>}
                    {btn.text.length > 25 && <span className="text-red-400"> (Too Long)</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Analysis */}
        <div className="bg-gray-900 border border-gray-700 rounded-lg p-4">
          <h3 className="text-lg font-semibold mb-3">📊 Button Analysis</h3>
          <div className="space-y-2 text-sm">
            {buttonTexts.map((btn, index) => {
              const isLong = btn.text.length > 20
              const isTooLong = btn.text.length > 25
              const hasEmoji = /[\u{1F000}-\u{1F6FF}]|[\u{2600}-\u{26FF}]/u.test(btn.text)

              return (
                <div key={index} className="flex justify-between items-center p-2 bg-gray-800 rounded">
                  <span className="font-mono text-xs">{btn.text}</span>
                  <div className="flex gap-2 text-xs">
                    <span className={isLong ? "text-yellow-400" : "text-green-400"}>{btn.text.length}ch</span>
                    {hasEmoji && <span className="text-blue-400">📱</span>}
                    {isTooLong && <span className="text-red-400">⚠️</span>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Recommendations */}
        <div className="mt-6 bg-blue-900 border border-blue-500 rounded-lg p-4">
          <h3 className="text-lg font-semibold mb-3 text-blue-400">💡 Mobile Optimization Recommendations</h3>
          <div className="space-y-2 text-sm">
            <div className="flex items-start gap-2">
              <span className="text-green-400">✅</span>
              <span>
                <strong>"Reveal"</strong> - Perfect length, clear and concise
              </span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-yellow-400">⚠️</span>
              <span>
                <strong>"Spread Toad Lore"</strong> - Acceptable but could be shorter on very small screens
              </span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-green-400">✅</span>
              <span>
                <strong>"SuperToby🌐"</strong> - Good length with recognizable emoji
              </span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-green-400">✅</span>
              <span>
                <strong>"Bushid0 Toadz"</strong> - Perfect length, memorable
              </span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-green-400">✅</span>
              <span>
                <strong>"🎲 Claim Random Element"</strong> - Clear call-to-action with 4 token emojis
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
