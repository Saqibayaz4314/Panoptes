import type { Config } from "tailwindcss";

const config: Config = {
    darkMode: ["class"],
    content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))'
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))'
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
          hover: 'hsl(var(--primary-hover) / <alpha-value>)'
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))'
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))'
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
          primary: 'hsl(var(--accent-primary-hsl) / <alpha-value>)',
          'primary-hover': 'hsl(var(--accent-primary-hover-hsl) / <alpha-value>)',
          cost: 'hsl(var(--accent-cost-hsl) / <alpha-value>)',
          success: 'hsl(var(--accent-success-hsl) / <alpha-value>)',
          error: 'hsl(var(--accent-error-hsl) / <alpha-value>)',
          warning: 'hsl(var(--accent-warning-hsl) / <alpha-value>)',
          info: 'hsl(var(--accent-info-hsl) / <alpha-value>)'
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive) / <alpha-value>)',
          foreground: 'hsl(var(--destructive-foreground) / <alpha-value>)',
          hover: 'hsl(var(--destructive-hover) / <alpha-value>)'
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        chart: {
          '1': 'hsl(var(--chart-1))',
          '2': 'hsl(var(--chart-2))',
          '3': 'hsl(var(--chart-3))',
          '4': 'hsl(var(--chart-4))',
          '5': 'hsl(var(--chart-5))',
          grid: 'hsl(var(--chart-grid) / <alpha-value>)',
          tick: 'hsl(var(--chart-tick) / <alpha-value>)',
          cursor: 'hsl(var(--chart-cursor) / <alpha-value>)',
          previous: 'rgb(var(--chart-previous-rgb) / <alpha-value>)',
          cost: {
            DEFAULT: 'hsl(var(--chart-cost) / <alpha-value>)',
            '1': 'rgb(var(--chart-cost-1-rgb) / <alpha-value>)',
            '2': 'rgb(var(--chart-cost-2-rgb) / <alpha-value>)',
            '3': 'rgb(var(--chart-cost-3-rgb) / <alpha-value>)',
            '4': 'rgb(var(--chart-cost-4-rgb) / <alpha-value>)',
            '5': 'rgb(var(--chart-cost-5-rgb) / <alpha-value>)',
            '6': 'rgb(var(--chart-cost-6-rgb) / <alpha-value>)',
            '7': 'rgb(var(--chart-cost-7-rgb) / <alpha-value>)',
            '8': 'rgb(var(--chart-cost-8-rgb) / <alpha-value>)'
          },
          aws: 'rgb(var(--chart-aws-rgb) / <alpha-value>)',
          gcp: 'rgb(var(--chart-gcp-rgb) / <alpha-value>)',
          azure: 'rgb(var(--chart-azure-rgb) / <alpha-value>)',
          k8s: 'rgb(var(--chart-k8s-rgb) / <alpha-value>)'
        },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar))',
          foreground: 'hsl(var(--sidebar-foreground))',
          primary: 'hsl(var(--sidebar-primary))',
          'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
          accent: 'hsl(var(--sidebar-accent))',
          'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
          border: 'hsl(var(--sidebar-border))',
          ring: 'hsl(var(--sidebar-ring))'
        },
        /* -- Panoptes semantic aliases (spec §3.1) --------------- */
        surface: {
          DEFAULT: 'hsl(var(--bg-surface-hsl) / <alpha-value>)',
          hover: 'hsl(var(--bg-surface-hover-hsl) / <alpha-value>)'
        },
        provider: {
          aws: 'hsl(var(--provider-aws-hsl) / <alpha-value>)',
          gcp: 'hsl(var(--provider-gcp-hsl) / <alpha-value>)',
          azure: 'hsl(var(--provider-azure-hsl) / <alpha-value>)',
          digitalocean: 'hsl(var(--provider-digitalocean-hsl) / <alpha-value>)',
          hetzner: 'hsl(var(--provider-hetzner-hsl) / <alpha-value>)',
          linode: 'hsl(var(--provider-linode-hsl) / <alpha-value>)',
          k8s: 'hsl(var(--provider-k8s-hsl) / <alpha-value>)'
        },
        brand: {
          DEFAULT: 'hsl(var(--brand) / <alpha-value>)',
          hover: 'hsl(var(--brand-hover) / <alpha-value>)',
          foreground: 'hsl(var(--brand-foreground) / <alpha-value>)'
        },
        control: {
          DEFAULT: 'hsl(var(--control-surface) / <alpha-value>)',
          foreground: 'hsl(var(--control-foreground) / <alpha-value>)',
          border: 'hsl(var(--control-border) / <alpha-value>)',
          thumb: 'hsl(var(--control-thumb) / <alpha-value>)'
        },
        focus: 'hsl(var(--focus) / <alpha-value>)',
        modal: 'hsl(var(--modal) / <alpha-value>)',
        code: {
          DEFAULT: 'hsl(var(--code) / <alpha-value>)',
          foreground: 'hsl(var(--code-foreground) / <alpha-value>)'
        },
        log: {
          DEFAULT: 'hsl(var(--log) / <alpha-value>)',
          foreground: 'hsl(var(--log-foreground) / <alpha-value>)'
        },
        success: {
          DEFAULT: 'hsl(var(--success) / <alpha-value>)',
          foreground: 'hsl(var(--success-foreground) / <alpha-value>)',
          muted: 'hsl(var(--success-muted) / <alpha-value>)',
          border: 'hsl(var(--status-success-border) / <alpha-value>)'
        },
        warning: {
          DEFAULT: 'hsl(var(--warning) / <alpha-value>)',
          foreground: 'hsl(var(--warning-foreground) / <alpha-value>)',
          muted: 'hsl(var(--warning-muted) / <alpha-value>)',
          border: 'hsl(var(--status-warning-border) / <alpha-value>)'
        },
        error: {
          DEFAULT: 'hsl(var(--error) / <alpha-value>)',
          foreground: 'hsl(var(--error-foreground) / <alpha-value>)',
          muted: 'hsl(var(--error-muted) / <alpha-value>)',
          border: 'hsl(var(--status-error-border) / <alpha-value>)',
          hover: 'hsl(var(--error-hover) / <alpha-value>)'
        },
        info: {
          DEFAULT: 'hsl(var(--info) / <alpha-value>)',
          foreground: 'hsl(var(--info-foreground) / <alpha-value>)',
          muted: 'hsl(var(--info-muted) / <alpha-value>)',
          border: 'hsl(var(--status-info-border) / <alpha-value>)'
        },
        marketing: {
          background: 'hsl(var(--marketing-background) / <alpha-value>)',
          muted: 'hsl(var(--marketing-muted) / <alpha-value>)',
          surface: 'hsl(var(--marketing-surface) / <alpha-value>)',
          raised: 'hsl(var(--marketing-raised) / <alpha-value>)',
          hover: 'hsl(var(--marketing-hover) / <alpha-value>)',
          foreground: 'hsl(var(--marketing-foreground) / <alpha-value>)',
          secondary: 'hsl(var(--marketing-secondary) / <alpha-value>)',
          border: 'hsl(var(--marketing-border) / <alpha-value>)'
        },
        feature: {
          inventory: 'hsl(var(--feature-inventory) / <alpha-value>)',
          cost: 'hsl(var(--feature-cost) / <alpha-value>)',
          drift: 'hsl(var(--feature-drift) / <alpha-value>)',
          security: 'hsl(var(--feature-security) / <alpha-value>)',
          kubernetes: 'hsl(var(--feature-kubernetes) / <alpha-value>)',
          ai: 'hsl(var(--feature-ai) / <alpha-value>)'
        },
        category: {
          compute: 'hsl(var(--category-compute) / <alpha-value>)',
          storage: 'hsl(var(--category-storage) / <alpha-value>)',
          network: 'hsl(var(--category-network) / <alpha-value>)',
          database: 'hsl(var(--category-database) / <alpha-value>)'
        },
        /* -- Marketing site palette (scoped via .pl in globals.css) -- */
        pl: {
          ink: 'rgb(var(--pl-ink) / <alpha-value>)',
          night: 'rgb(var(--pl-night) / <alpha-value>)',
          panel: 'rgb(var(--pl-panel) / <alpha-value>)',
          line: 'rgb(var(--pl-line) / <alpha-value>)',
          fog: 'rgb(var(--pl-fog) / <alpha-value>)',
          snow: 'rgb(var(--pl-snow) / <alpha-value>)',
          paper: 'rgb(var(--pl-paper) / <alpha-value>)',
          'paper-deep': 'rgb(var(--pl-paper-deep) / <alpha-value>)',
          graphite: 'rgb(var(--pl-graphite) / <alpha-value>)',
          slate: 'rgb(var(--pl-slate) / <alpha-value>)',
          rule: 'rgb(var(--pl-rule) / <alpha-value>)',
          teal: 'rgb(var(--pl-teal) / <alpha-value>)',
          'teal-deep': 'rgb(var(--pl-teal-deep) / <alpha-value>)',
          amber: 'rgb(var(--pl-amber) / <alpha-value>)',
          'amber-deep': 'rgb(var(--pl-amber-deep) / <alpha-value>)',
          coral: 'rgb(var(--pl-coral) / <alpha-value>)',
          'coral-deep': 'rgb(var(--pl-coral-deep) / <alpha-value>)'
        },
        overlay: 'hsl(var(--overlay) / var(--overlay-opacity))',
        'shadow-color': 'hsl(var(--shadow-color) / <alpha-value>)'
      },
      boxShadow: {
        control: 'var(--shadow-control)',
        popover: 'var(--shadow-popover)',
        modal: 'var(--shadow-modal)'
      },
      keyframes: {
        'float-slow': {
          '0%, 100%': { transform: 'translate(0, 0) scale(1)' },
          '50%': { transform: 'translate(24px, -28px) scale(1.04)' }
        }
      },
      animation: {
        'float-slow': 'float-slow 16s ease-in-out infinite'
      },
      fontFamily: {
        /* Legacy aliases: display/serif utilities resolve to Inter so no
           serif or display face can render anywhere (spec §3.2). */
        display: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        serif: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace']
      },
      borderRadius: {
        sm: 'calc(var(--radius) - 2px)',
        md: 'var(--radius)',
        lg: 'calc(var(--radius) + 2px)',
        xl: 'calc(var(--radius) + 4px)',
        '2xl': 'calc(var(--radius) + 6px)'
      }
    }
  },
  plugins: [require("tailwindcss-animate")],
};
export default config;
