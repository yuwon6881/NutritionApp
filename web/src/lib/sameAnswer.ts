/** Whether two answers read from JSON say the same thing. A launch that learns nothing new saves and redraws nothing. */
export const sameAnswer=(one:unknown,other:unknown)=>one===other||JSON.stringify(one)===JSON.stringify(other);
