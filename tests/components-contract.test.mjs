import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("Contratos Normativos de UI e Guardrails (Footer, Navbar, Canal Único)", () => {
  const footerContent = fs.readFileSync(path.join(rootDir, "src/components/Footer.tsx"), "utf-8");
  const navbarContent = fs.readFileSync(path.join(rootDir, "src/components/Navbar.tsx"), "utf-8");
  const heroContent = fs.readFileSync(path.join(rootDir, "src/components/Hero.tsx"), "utf-8");

  // 1. Copyright obrigatório e link da Sysotto
  const expectedCopyright = "© 2026 Rainha das Polpas. Todos os direitos reservados. Desenvolvido por";
  assert.ok(
    footerContent.includes(expectedCopyright),
    `Footer deve conter o texto normativo de copyright: "${expectedCopyright}"`
  );
  assert.ok(
    footerContent.includes('href="https://sysotto.com"') && footerContent.includes('target="_blank"'),
    "Footer deve conter link seguro para https://sysotto.com"
  );
  assert.ok(
    !footerContent.includes("Delícia Natural"),
    "Marca legada Delícia Natural deve ter sido totalmente eliminada"
  );

  const whatsappConsumers = [
    "app/layout.tsx",
    "components/CartDrawer.tsx",
    "components/FloatingWhatsAppButton.tsx",
    "components/Footer.tsx",
    "components/CustomerAccountModal.tsx",
    "components/Navbar.tsx",
    "components/ProductCard.tsx",
    "components/ProductDetailModal.tsx",
  ];
  for (const file of whatsappConsumers) {
    const source = fs.readFileSync(path.join(rootDir, "src", file), "utf-8");
    assert.match(source, /from "@\/lib\/whatsapp"/, file);
  }

  for (const directory of ["app", "components"]) {
    for (const file of fs.readdirSync(path.join(rootDir, "src", directory)).filter((name) => /\.tsx?$/.test(name))) {
      const source = fs.readFileSync(path.join(rootDir, "src", directory, file), "utf-8");
      assert.doesNotMatch(source, /wa\.me\/|5588997099082|99709-9082/, file);
    }
  }

  // 3. Ausência de links href="#" vazios sem âncora
  const checkEmptyHrefs = (fileText, fileName) => {
    const matches = fileText.match(/href=["']#["']/g);
    assert.strictEqual(
      matches,
      null,
      `${fileName} não deve possuir href="#" vazios sem âncora semântica`
    );
  };

  checkEmptyHrefs(footerContent, "Footer.tsx");
  checkEmptyHrefs(navbarContent, "Navbar.tsx");
  checkEmptyHrefs(heroContent, "Hero.tsx");
});

test("Helper getAssetPath - Resolução de subpaths multi-origem", async () => {
  const assetsModulePath = path.join(rootDir, "src/lib/assets.ts");
  const content = fs.readFileSync(assetsModulePath, "utf-8");
  assert.ok(content.includes("NEXT_PUBLIC_BASE_PATH"), "Helper deve ler NEXT_PUBLIC_BASE_PATH");
});


test("SEO usa a URL canônica do domínio dedicado", () => {
  const read = (file) => fs.readFileSync(path.join(rootDir, file), "utf-8");
  assert.match(read("src/lib/site.ts"), /https:\/\/rainhadaspolpas\.sysotto\.com/);
  for (const file of ["layout.tsx", "robots.ts", "sitemap.ts"]) {
    assert.match(read(`src/app/${file}`), /from "@\/lib\/site"/);
  }
  assert.match(read(".env.example"), /^NEXT_PUBLIC_BASE_PATH=""$/m);
  assert.match(read(".github/workflows/deploy-pages.yml"), /NEXT_PUBLIC_BASE_PATH: ""/);
});
