import { UserIcon } from "@phosphor-icons/react";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { DEFAULT_SIZE } from "./config";
import { cn } from "./utils";

type AvatarStatus = "online" | "busy" | "away" | "offline" | "notification";

const avatarVariants = cva(["relative inline-flex shrink-0"], {
	variants: {
		size: {
			xxs: "size-5",
			xs: "size-6",
			sm: "size-8",
			md: "size-10",
			lg: "size-14",
		},
	},
	defaultVariants: {
		size: "sm",
	},
});

const statusColors: Record<AvatarStatus, string> = {
	online: "bg-success",
	busy: "bg-error",
	away: "bg-yellow",
	offline: "bg-fill-disabled",
	notification: "bg-error",
};

const statusSizes: Record<string, string> = {
	xxs: "size-1.5 border",
	xs: "size-2 border",
	sm: "size-2.5 border",
	md: "size-3 border-2",
	lg: "size-3.5 border-2",
};

const iconSizes: Record<string, number> = {
	xxs: 12,
	xs: 14,
	sm: 16,
	md: 20,
	lg: 24,
};

interface AvatarProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof avatarVariants> {
	src?: string;
	fallbackSrcs?: string[];
	alt?: string;
	initials?: string;
	/** Drawn instead of the initials when no image can be shown. */
	fallback?: React.ReactNode;
	status?: AvatarStatus;
	/** Class for the image being shown once it has loaded, by its URL, so it follows a fallback source. */
	getImageClassName?: (src: string) => string | undefined;
}

interface AvatarImageProps {
	src: string;
	alt: string;
	loadedClassName: string | undefined;
	onError: () => void;
}

/** Keyed by its URL, so every source starts out as not loaded, one shown before included. */
function AvatarImage({ src, alt, loadedClassName, onError }: AvatarImageProps) {
	const [loaded, setLoaded] = React.useState(false);
	return (
		<img
			src={src}
			alt={alt}
			className={cn("size-full object-cover", loaded && loadedClassName)}
			onLoad={() => setLoaded(true)}
			onError={onError}
		/>
	);
}

const Avatar = React.forwardRef<HTMLDivElement, AvatarProps>(
	(
		{ className, size: sizeProp, src, fallbackSrcs, alt, initials, fallback, status, getImageClassName, ...props },
		ref,
	) => {
		const size = sizeProp ?? DEFAULT_SIZE;
		const fallbackKey = fallbackSrcs?.join("\0") ?? "";
		const imageSources = Array.from(
			new Set([src, ...(fallbackSrcs ?? [])].filter((source): source is string => !!source)),
		);
		const [imgIndex, setImgIndex] = React.useState(0);
		const [imgError, setImgError] = React.useState(false);
		React.useEffect(() => {
			void src;
			void fallbackKey;
			setImgIndex(0);
			setImgError(false);
		}, [src, fallbackKey]);
		React.useEffect(() => {
			if (!imgError) return;
			const retry = () => {
				setImgIndex(0);
				setImgError(false);
			};
			window.addEventListener("online", retry);
			return () => window.removeEventListener("online", retry);
		}, [imgError]);
		const imageSrc = imageSources[imgIndex];
		const showImage = imageSrc && !imgError;
		const showFallback = !showImage && !!fallback;
		const showInitials = !showImage && !fallback && initials;
		const showIcon = !showImage && !fallback && !initials;
		const handleImageError = () => {
			if (imgIndex < imageSources.length - 1) {
				setImgIndex((index) => index + 1);
				return;
			}
			setImgError(true);
		};

		return (
			<div className={cn(avatarVariants({ size, className }))} ref={ref} {...props}>
				<div className="size-full rounded-full overflow-hidden flex items-center justify-center">
					{showImage && (
						<AvatarImage
							key={imageSrc}
							src={imageSrc}
							alt={alt || ""}
							loadedClassName={getImageClassName?.(imageSrc)}
							onError={handleImageError}
						/>
					)}
					{showFallback && fallback}
					{showInitials && (
						<div
							className={cn(
								"size-full flex items-center justify-center bg-fill-weak font-semibold text-fg",
								size === "lg" ? "text-sm" : "text-xs",
							)}
						>
							{initials}
						</div>
					)}
					{showIcon && (
						<div className="size-full flex items-center justify-center bg-fill-weak text-icon">
							<UserIcon size={iconSizes[size ?? "md"]} weight="bold" />
						</div>
					)}
				</div>
				{status && (
					<span
						className={cn(
							"absolute bottom-0 right-0 rounded-full border-background",
							statusSizes[size ?? "md"],
							statusColors[status],
						)}
					/>
				)}
			</div>
		);
	},
);
Avatar.displayName = "Avatar";

const overflowSizes: Record<string, string> = {
	xxs: "size-5 text-xs",
	xs: "size-6 text-xs",
	sm: "size-8 text-xs",
	md: "size-10 text-xs",
	lg: "size-14 text-sm",
};

interface AvatarGroupProps extends React.HTMLAttributes<HTMLDivElement> {
	max?: number;
	size?: "xxs" | "xs" | "sm" | "md" | "lg";
}

const AvatarGroup = React.forwardRef<HTMLDivElement, AvatarGroupProps>(
	({ className, max, size: sizeProp, children, ...props }, ref) => {
		const size = sizeProp ?? DEFAULT_SIZE;
		const childArray = React.Children.toArray(children);
		const visible = max ? childArray.slice(0, max) : childArray;
		const overflow = max ? childArray.length - max : 0;

		return (
			<div className={cn("flex items-center -space-x-2", className)} ref={ref} {...props}>
				{visible.map((child, i) => (
					<div key={i} className="ring-2 ring-background rounded-full">
						{child}
					</div>
				))}
				{overflow > 0 && (
					<div
						className={cn(
							"flex items-center justify-center rounded-full bg-fill-weak font-semibold text-fg ring-2 ring-background",
							overflowSizes[size],
						)}
					>
						{overflow}+
					</div>
				)}
			</div>
		);
	},
);
AvatarGroup.displayName = "AvatarGroup";

export { Avatar, AvatarGroup, avatarVariants };
export type { AvatarProps, AvatarGroupProps, AvatarStatus };
