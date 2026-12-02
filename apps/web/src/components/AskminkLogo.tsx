interface AskminkLogoProps {
  className?: string;
}

export function AskminkLogo({ className = 'size-9' }: AskminkLogoProps) {
  return (
    <svg
      viewBox="40 62 435 388"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="minkBlueGrad" x1="12%" y1="42%" x2="78%" y2="86%">
          <stop offset="0%" stopColor="#26A4FF" />
          <stop offset="48%" stopColor="#0C7BF6" />
          <stop offset="100%" stopColor="#0057E7" />
        </linearGradient>
        <linearGradient id="innerEarGrad" x1="15%" y1="15%" x2="85%" y2="85%">
          <stop offset="0%" stopColor="#24A0FF" />
          <stop offset="100%" stopColor="#0973F2" />
        </linearGradient>
        <linearGradient id="sparkleGrad" x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#1ED2FF" />
          <stop offset="100%" stopColor="#00B4FF" />
        </linearGradient>
        <linearGradient id="cheekShadowGrad" x1="15%" y1="80%" x2="82%" y2="25%">
          <stop offset="0%" stopColor="#E1ECFA" />
          <stop offset="100%" stopColor="#EDF4FD" />
        </linearGradient>
      </defs>
      <rect x="40" y="62" width="435" height="388" fill="#FFFFFF" />
      <path
        d="M 118 292 C 150 280, 192 284, 226 304 C 256 322, 294 326, 336 326 L 336 342 C 284 340, 236 368, 224 410 C 162 406, 114 374, 112 318 C 112 306, 114 298, 118 292 Z"
        fill="url(#cheekShadowGrad)"
      />
      <path
        d="M 358 166 C 370 175, 382 187, 392 201 C 382 207, 367 205, 356 196 C 350 187, 351 174, 358 166 Z"
        fill="#DCEAFB"
      />
      <path
        d="M 410 370 Q 413 376, 407 376 C 386 361, 355 358, 322 373 C 276 393, 224 450, 154 450 C 86 450, 40 402, 40 336 C 40 282, 74 238, 106 218 C 92 164, 130 114, 179 114 C 204 114, 222 123, 234 137 C 262 129, 298 132, 322 145 C 336 136, 352 134, 365 137 C 390 143, 402 174, 392 201 C 381 187, 368 175, 358 168 C 351 174, 349 184, 351 193 C 324 162, 280 144, 236 154 C 220 137, 200 129, 179 129 C 141 129, 112 170, 126 218 C 129 226, 132 231, 135 236 C 120 262, 114 290, 118 320 C 123 370, 166 402, 222 402 C 230 352, 278 323, 333 323 C 372 323, 398 344, 410 370 Z"
        fill="url(#minkBlueGrad)"
      />
      <path
        d="M 148 215 C 131 196, 136 156, 168 145 C 186 139, 203 146, 213 159 C 216 163, 214 168, 208 171 C 187 180, 168 196, 157 214 C 154 218, 150 218, 148 215 Z"
        fill="url(#innerEarGrad)"
      />
      <path
        d="M 423.4 63.5 Q 425 60.5, 426.6 63.5 C 431 94, 441 104, 468.5 109.4 Q 471.5 111, 468.5 112.6 C 441 118, 431 128, 426.6 158.5 Q 425 161.5, 423.4 158.5 C 419 128, 409 118, 381.5 112.6 Q 378.5 111, 381.5 109.4 C 409 104, 419 94, 423.4 63.5 Z"
        fill="url(#sparkleGrad)"
      />
      <g stroke="#0B1D42" strokeLinecap="round" strokeLinejoin="round">
        <path d="M 248 234 C 260 202, 298 202, 310 233" strokeWidth="16.5" />
        <path d="M 381 229 C 387 205, 403 206, 409 230" strokeWidth="11.5" />
        <path
          d="M 358 245 C 371 241, 389 241, 399 245 C 405 248, 405 256, 398 263 C 391 269, 385 273, 379 273 C 372 273, 364 268, 357 260 C 351 254, 352 247, 358 245 Z"
          fill="#0B1D42"
          stroke="none"
        />
        <path d="M 379 270 C 373 290, 348 294, 332 277" strokeWidth="7.5" />
        <path d="M 267 263 Q 230 258, 198 274" strokeWidth="6.2" />
        <path d="M 269 276 Q 232 284, 203 306" strokeWidth="6.2" />
        <path d="M 271 290 Q 243 304, 223 329" strokeWidth="6.2" />
        <path d="M 423 255 Q 448 249, 472 256" strokeWidth="5.8" />
        <path d="M 423 269 Q 449 272, 471 286" strokeWidth="5.8" />
        <path d="M 421 284 Q 442 294, 457 314" strokeWidth="5.8" />
      </g>
    </svg>
  );
}
