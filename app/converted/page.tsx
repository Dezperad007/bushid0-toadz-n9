export default function ConvertedPage() {
  return (
    <div className="min-h-screen">
      <div className="container mx-auto p-8">
        <div className="max-w-4xl mx-auto bg-card rounded-lg shadow-lg p-8">
          <h1 className="text-4xl font-bold text-center mb-8 text-foreground">Welcome to Your Converted Page</h1>

          <div className="space-y-6 text-foreground">
            <section>
              <h2 className="text-2xl font-semibold mb-4">About This Page</h2>
              <p className="text-muted-foreground leading-relaxed">
                This is your converted HTML page, now running as a Next.js application. The content has been transformed
                into modern React components with proper styling and responsive design.
              </p>
            </section>

            <section>
              <h2 className="text-2xl font-semibold mb-4">Features</h2>
              <ul className="list-disc list-inside space-y-2 text-muted-foreground">
                <li>Fully responsive design that works on all devices</li>
                <li>Dark mode support enabled by default</li>
                <li>Modern React components with TypeScript</li>
                <li>Optimized performance with Next.js</li>
              </ul>
            </section>

            <section>
              <h2 className="text-2xl font-semibold mb-4">Next Steps</h2>
              <p className="text-muted-foreground leading-relaxed mb-4">
                You can now customize this page further by editing the content, adding more components, or integrating
                it with your existing application.
              </p>
              <div className="flex gap-4 flex-wrap">
                <a
                  href="/"
                  className="inline-flex items-center justify-center rounded-md bg-primary px-6 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
                >
                  Go to Home
                </a>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
