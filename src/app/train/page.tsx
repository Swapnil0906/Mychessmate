import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import styles from "@/components/training/Training.module.css";

export const metadata = { title: "Train" };

export default function Page() {
  return (
    <section className={styles.panel}>
      <h1>Train</h1>
      <Link className={styles.entry} href="/train/coordinates">
        <Icon name="train" size={28} />
        <div>
          <h2>Coordinate Recognition</h2>
          <p>Find the named square on an empty board. Practice from either side or switch between both.</p>
          <strong>Set up practice <Icon name="arrow" size={18} /></strong>
        </div>
      </Link>
      <Link className={styles.entry} href="/train/notation">
        <Icon name="lessons" size={28} />
        <div>
          <h2>Algebraic Notation</h2>
          <p>Play a move from its notation or watch a move and write it down.</p>
          <strong>Read &amp; Execute · Observe &amp; Write <Icon name="arrow" size={18} /></strong>
        </div>
      </Link>
    </section>
  );
}
