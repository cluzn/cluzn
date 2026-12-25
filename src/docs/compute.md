# GPU desk

How prepaid GPU time works, from the price to the machine.

You buy hours on a GPU model at the price of today and use them later. The USDG stays in the contract until minutes are used.

## Buy

The [GPU desk](/compute) lists the models with their price per hour and the age of that price. Hours can be used within 30, 90 or 180 days. A longer time costs a little more, and the desk shows how much.

A price older than 24 hours stops new purchases by itself. One change can move a price by at most 25%, and only once an hour.

## Start a machine

You choose how many minutes to set aside, name a container image and add your public SSH key. The operator gets the machine, reports the start on the chain and you see where to connect. Never enter a private key. The form refuses it.

## Stop and settle

You pay for the minutes that ran, never for more than you set aside or more than passed on the clock. Inside that limit you trust the operator: a contract cannot look into a machine.

When a job is not settled within a day after its time ran out, you can end it yourself and your minutes come back.

## Give hours back

Minutes you did not use can be given back for USDG, less a fee of 2%. That works at any time, also while sales are paused.
