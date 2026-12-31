import type { Metadata } from "next";
import { Hub } from "./Hub";

export const metadata: Metadata = {
  title: "Home",
};

export default function HomePage() {
  return <Hub />;
}
