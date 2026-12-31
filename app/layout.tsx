import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'Sino Naija Gadgets | Sales & Receipts', description: 'Digital sales and receipt management for Sino Naija Gadgets.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
