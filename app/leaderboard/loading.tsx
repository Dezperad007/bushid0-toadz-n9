import { SafeAreaWrapper } from "@/components/safe-area-wrapper"

export default function Loading() {
  return (
    <SafeAreaWrapper>
      <div className="min-h-screen bg-black flex justify-center items-center">
        <div className="bg-[#001F3F] border-2 border-[#7B61FF] rounded-lg p-8 text-white text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#7B61FF] mx-auto mb-4"></div>
          <div>Loading Bushid0 Toadz...</div>
        </div>
      </div>
    </SafeAreaWrapper>
  )
}
