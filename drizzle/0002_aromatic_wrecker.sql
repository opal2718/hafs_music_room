ALTER TABLE `notifications` ADD `is_anonymous` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `recommendations` ADD `is_anonymous` integer DEFAULT 0 NOT NULL;