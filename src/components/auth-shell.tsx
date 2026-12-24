import Image from "next/image";

export function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="flex flex-col justify-between gap-10 bg-navy-950 p-8 text-white lg:p-14">
        <p className="text-xl font-bold">CTaDel NEXUS</p>
        <div>
          <p className="max-w-md text-4xl leading-tight font-bold lg:text-5xl">
            <span className="block">One Team.</span> <span className="block">One Ecosystem.</span>{" "}
            <span className="block">Complete Control.</span>
          </p>
          <p className="mt-4 text-lg text-tint-100">Training &amp; Vendor Operations</p>
        </div>
        <p className="hidden text-tint-100 lg:block">Hexaware · Hexavarsity</p>
      </div>
      <div className="flex items-center justify-center bg-white p-8">
        <div className="w-full max-w-sm">
          <Image
            src="/ctadel-logo.png"
            alt="Hexaware Hexavarsity CTaDel"
            width={193}
            height={100}
            priority
          />
          <h1 className="mt-8 mb-5 text-2xl font-bold text-navy-800">{title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}
