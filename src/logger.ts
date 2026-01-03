import chalk from "chalk";

export const logger = {
  info: (message: string) => {
    console.log(chalk.bgCyan(" INFO "), chalk.cyan(message));
  },
  warn: (message: string) => {
    console.log(chalk.bgYellow(" WARN "), chalk.yellow(message));
  },
  debug: (message: string) => {
    console.log(chalk.bgGreen(" DEBUG "), chalk.green(message));
  },
  error: (message: string) => {
    console.log(chalk.bgRed(" ERROR "), chalk.red(message));
  },
  death: (message: string) => {
    console.log(chalk.bgRedBright(" DEATH "), chalk.redBright(message));
  },
};
