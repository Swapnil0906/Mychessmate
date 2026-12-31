import Link from "next/link";
import { routes, upcoming, type Feature } from "@/lib/routes";
import { Icon } from "./Icon";

export function FeatureLinks({ items }: { items: (Feature | "settings")[] }) {
  return (
    <div className="features">
      {items.map(id => (
        <Link href={routes[id].href} key={id}>
          <Icon name={id} />
          <span>{routes[id].label}</span>
          {id !== "settings" && <small>Upcoming</small>}
          <Icon name="next" size={17} />
        </Link>
      ))}
    </div>
  );
}

export function Upcoming({ id }: { id: Feature }) {
  return (
    <section className="empty">
      <Icon name={id} size={40} />
      <p className="eyebrow">In development</p>
      <h1>{routes[id].label}</h1>
      <p>{upcoming[id]}</p>
      <Link href="/" className="action">Back to Home <Icon name="arrow" /></Link>
    </section>
  );
}
