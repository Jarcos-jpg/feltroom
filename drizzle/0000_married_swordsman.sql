CREATE TABLE `members` (
	`actor` text NOT NULL,
	`game` text NOT NULL,
	`seat` text NOT NULL,
	PRIMARY KEY(`actor`, `game`)
);
--> statement-breakpoint
CREATE TABLE `game_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL
);
