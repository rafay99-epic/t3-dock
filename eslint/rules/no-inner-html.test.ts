import noInnerHtml from "./no-inner-html.ts";
import { syntaxTester } from "../tester.ts";

syntaxTester.run("no-inner-html", noInnerHtml, {
  valid: [`const html = el.innerHTML;`, `const a = <div>{text}</div>;`],
  invalid: [
    { code: `const a = <div dangerouslySetInnerHTML={{ __html: x }} />;`, errors: [{ messageId: "html" }] },
    { code: `el.innerHTML = markdown;`, errors: [{ messageId: "html" }] },
    { code: `el.insertAdjacentHTML("beforeend", x);`, errors: [{ messageId: "html" }] },
  ],
});
