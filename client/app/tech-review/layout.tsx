import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "技术文档审查系统",
  description: "基于Mastra Agent的自动化技术文档审查系统",
};

export default function TechReviewLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}