CREATE TABLE `presence` (
	`user_id` text PRIMARY KEY NOT NULL,
	`last_seen` integer NOT NULL,
	`active` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
