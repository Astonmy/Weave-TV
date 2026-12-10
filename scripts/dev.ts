const packages = ["@weavetv/web", "@weavetv/server"];
const children = packages.map((name) =>
  Bun.spawn([process.execPath, "run", "--filter", name, "dev"], {
    stdio: ["inherit", "inherit", "inherit"],
  }),
);

const stop = () => {
  for (const child of children) child.kill();
  process.exit();
};

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

const codes = await Promise.all(children.map((child) => child.exited));
process.exitCode = Math.max(...codes);
