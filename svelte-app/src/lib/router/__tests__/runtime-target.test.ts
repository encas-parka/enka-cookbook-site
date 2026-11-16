import { describe, expect, it } from "vitest";
import { splitRuntimeTarget } from "../runtime-target";

describe("splitRuntimeTarget — cible runtime `pathname?query`", () => {
  it("laisse un chemin sans query intact", () => {
    expect(splitRuntimeTarget("/recipe/abc/edit")).toEqual({
      pathname: "/recipe/abc/edit",
    });
  });

  it("sépare la query du pathname", () => {
    expect(splitRuntimeTarget("/recipe/abc?event=e1")).toEqual({
      pathname: "/recipe/abc",
      search: "?event=e1",
    });
  });

  it("préserve les valeurs encodées et les query multiples", () => {
    expect(
      splitRuntimeTarget("/event/e1/recipes?meal=undated&who=a%20b"),
    ).toEqual({
      pathname: "/event/e1/recipes",
      search: "?meal=undated&who=a%20b",
    });
  });
});
