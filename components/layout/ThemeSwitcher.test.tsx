import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { STORAGE_KEY } from "@/lib/theme";
import { ThemeSwitcher } from "./ThemeSwitcher";

describe("ThemeSwitcher", () => {
  test("ライト/ダークを切り替えると data-theme と localStorage が更新される", () => {
    document.documentElement.dataset.theme = "light";
    render(<ThemeSwitcher />);

    const lightBtn = screen.getByRole("radio", { name: "ライト" });
    const darkBtn = screen.getByRole("radio", { name: "ダーク" });

    expect(lightBtn.getAttribute("aria-checked")).toBe("true");
    expect(darkBtn.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(darkBtn);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")).toEqual({ theme: "dark" });
    expect(darkBtn.getAttribute("aria-checked")).toBe("true");
    expect(lightBtn.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(lightBtn);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")).toEqual({ theme: "light" });
  });
});
