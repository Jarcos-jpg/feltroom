import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {title: "Feltroom · Poker table ledger",description: "Track buy-ins, settle your game, and revisit your poker nights.",manifest:"/manifest.webmanifest",appleWebApp:{capable:true,title:"Feltroom",statusBarStyle:"default"},icons: {icon:"/favicon.svg",apple:"/icons/apple-touch-icon.png"},referrer:"no-referrer"};
export const viewport: Viewport = {themeColor:"#173d30",width:"device-width",initialScale:1};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>;}
