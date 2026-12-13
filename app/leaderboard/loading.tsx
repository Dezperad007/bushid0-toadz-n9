import { SafeAreaWrapper } from "@/components/safe-area-wrapper"

export default function Loading() {
  return (
    <SafeAreaWrapper>
      <div className="min-h-screen bg-[#000d1a] flex justify-center items-center" role="status" aria-live="polite">
        <div className="bg-[#001F3F] border border-[#e0b23a]/50 rounded-xl p-8 text-white text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#e0b23a] mx-auto mb-4"></div>
          <div>🌀 gathering the toadgang…</div>
        </div>
      </div>
    </SafeAreaWrapper>
  )
}
