import './globals.css'; import type { Metadata } from 'next'; import { AppProvider } from '@/components/Auth';
export const metadata: Metadata = { title: 'Ertha CarbonHub', description: 'Carbon data management by Ertha Energy' };
export default function Root({ children }: { children: React.ReactNode }) { return <html lang="en"><body><AppProvider>{children}</AppProvider></body></html>; }
