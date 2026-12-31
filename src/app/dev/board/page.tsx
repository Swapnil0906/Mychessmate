import { notFound } from "next/navigation";
import { BoardLab } from "./BoardLab";

export default function BoardLabPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <BoardLab />;
}
