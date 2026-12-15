import type { Metadata } from 'next';
import '@ant-design/v5-patch-for-react-19';
import { AntdRegistry } from '@ant-design/nextjs-registry';
import './globals.css';

export const metadata: Metadata = { title: 'Scene Builder', description: 'Build and export video scene mappings.' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><AntdRegistry>{children}</AntdRegistry></body></html>;
}
