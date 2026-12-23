export function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="section-title px-1">{title}</h2>
      {children}
    </section>
  );
}
