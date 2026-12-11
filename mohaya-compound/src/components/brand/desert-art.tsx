import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Desert landscape with contemporary villas and palms — from the approved
 * design reference. Pure SVG: no network image, scales to any container.
 */
export function DesertArt({ title, className }: { title: string; className?: string }) {
  const uid = useId().replace(/:/g, "");
  const grain = `grain-${uid}`;
  const palm = `palm-${uid}`;
  const titleId = `art-title-${uid}`;
  return (
    <svg
      viewBox="0 0 600 620"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-labelledby={titleId}
      className={cn("block size-full", className)}
    >
      <title id={titleId}>{title}</title>
      <defs>
        <pattern id={grain} width="7" height="7" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".5" fill="#9c7750" opacity=".13" />
          <circle cx="5" cy="4" r=".4" fill="#fff" opacity=".2" />
        </pattern>
        <g id={palm}>
          <path d="M0 0C-5-53 9-103 0-153" fill="none" stroke="#8b6844" strokeWidth="9" strokeLinecap="round" />
          <path
            d="M0-150C-24-192-65-177-77-157C-46-165-20-160 0-150M1-152C-15-204-45-212-62-200C-30-190-16-174 1-152M1-152C4-204 28-217 48-202C22-190 10-172 1-152M1-152C29-191 66-185 81-165C45-174 23-164 1-152M1-149C27-151 49-132 50-109C32-132 16-141 1-149M0-149C-32-151-49-129-48-110C-25-132-12-142 0-149"
            fill="#476548"
          />
          <path d="M0-150Q-39-193-72-160M1-152Q35-191 73-169M1-151Q-13-195-57-199M1-152Q14-195 45-200" fill="none" stroke="#789061" strokeWidth="2" />
        </g>
      </defs>
      <rect width="600" height="620" fill="#eadbbf" />
      <circle cx="435" cy="128" r="50" fill="#f7edd8" />
      <path d="M0 250Q104 153 264 243T600 219V620H0" fill="#d5b88c" />
      <path d="M0 315Q165 213 326 297T600 265V620H0" fill="#c8a575" />
      <path d="M0 370Q155 283 300 348T600 317V620H0" fill="#e0c59a" />
      <path d="M0 450Q156 351 330 441T600 398V620H0" fill="#c7a16b" />
      <path d="M0 505Q161 429 340 487T600 477V620H0" fill="#e9d4ae" />
      <g opacity=".9">
        <path d="M122 392V252l124-61 109 48v153z" fill="#a88b61" />
        <path d="M122 252l124-61v201H122z" fill="#e9d4ac" />
        <path d="M246 191l109 48v153H246z" fill="#bd9e70" />
        <path d="M153 275h66v117h-66z" fill="#40584a" />
        <path d="M266 257h59v78h-59z" fill="#536856" />
        <path d="M300 257v78M266 291h59" stroke="#a6b193" strokeWidth="2" />
        <path d="M122 252l124-61 109 48" fill="none" stroke="#f1e3c7" strokeWidth="4" />
        <path d="M335 425V307l114-48 100 44v122z" fill="#b79869" />
        <path d="M335 307l114-48v166H335z" fill="#e2c79c" />
        <path d="M449 259l100 44v122h-100z" fill="#b29367" />
        <path d="M365 330h57v95h-57z" fill="#40584a" />
        <path d="M468 324h52v60h-52z" fill="#536856" />
        <path d="M494 324v60" stroke="#a6b193" strokeWidth="2" />
      </g>
      <path d="M0 430Q185 394 308 466T600 447V620H0" fill="#d9bb8a" />
      <path d="M0 500Q140 465 262 512T600 506V620H0" fill="#ead8b6" />
      <use href={`#${palm}`} transform="translate(84 483) scale(1.3)" />
      <use href={`#${palm}`} transform="translate(536 507) scale(1.2)" />
      <use href={`#${palm}`} transform="translate(294 424) scale(.74)" />
      <path d="M0 570Q160 535 285 568T600 556V620H0" fill="#b99a65" />
      <rect width="600" height="620" fill={`url(#${grain})`} />
    </svg>
  );
}
